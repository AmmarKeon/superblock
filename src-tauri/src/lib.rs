#[cfg(unix)]
pub mod fs_unix;
#[cfg(windows)]
pub mod fs_win;
pub mod fsys;
pub mod history;
pub mod query;
pub mod scan;

use parking_lot::{Mutex, RwLock};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
struct AppState {
    scan: RwLock<Option<scan::Scan>>,
    growth: Mutex<Option<history::Growth>>,
    progress: Mutex<Option<Arc<scan::Progress>>>,
    busy: AtomicBool,
}

#[derive(Serialize, Clone)]
struct ProgressEvent {
    files: u64,
    dirs: u64,
    bytes: u64,
    denied: u64,
    current: String,
    elapsed_ms: u64,
}

#[tauri::command]
fn list_drives() -> Vec<fsys::Drive> {
    fsys::list_drives()
}

#[tauri::command]
fn start_scan(app: AppHandle, state: State<'_, AppState>, roots: Vec<String>, exclude: Vec<String>) -> Result<(), String> {
    let roots: Vec<String> = roots.iter().map(|r| normalize_root(r)).collect();
    if roots.is_empty() {
        return Err("Nothing to scan".into());
    }
    if let Some(bad) = roots.iter().find(|r| !std::path::Path::new(r).is_dir()) {
        return Err(format!("{bad} is not a folder"));
    }
    if state.busy.swap(true, Relaxed) {
        return Err("A scan is already running".into());
    }
    let progress = Arc::new(scan::Progress::new());
    *state.progress.lock() = Some(progress.clone());

    std::thread::spawn(move || {
        let started = Instant::now();
        let done = Arc::new(AtomicBool::new(false));
        let ticker = {
            let (app, progress, done) = (app.clone(), progress.clone(), done.clone());
            std::thread::spawn(move || {
                while !done.load(Relaxed) {
                    let _ = app.emit("scan-progress", snapshot(&progress, started));
                    std::thread::sleep(Duration::from_millis(100));
                }
            })
        };

        let result = scan::run(&roots, &exclude, &progress, scan::now_unix());
        done.store(true, Relaxed);
        let _ = ticker.join();

        let state = app.state::<AppState>();
        if progress.cancel.load(Relaxed) {
            state.busy.store(false, Relaxed);
            let _ = app.emit("scan-cancelled", ());
            return;
        }
        let growth = app.path().app_data_dir().map(|dir| history::record(&dir, &result)).ok();
        let summary = query::summary(&result);
        *state.scan.write() = Some(result);
        *state.growth.lock() = growth;
        state.busy.store(false, Relaxed);
        let _ = app.emit("scan-done", summary);
    });
    Ok(())
}

fn normalize_root(root: &str) -> String {
    let r = root.trim();
    if cfg!(windows) {
        let r = r.replace('/', "\\");
        if r.len() == 2 && r.ends_with(':') {
            return format!("{r}\\");
        }
        if r.len() > 3 {
            return r.trim_end_matches('\\').to_string();
        }
        return r;
    }
    if r.len() > 1 { r.trim_end_matches('/').to_string() } else { r.to_string() }
}

fn snapshot(p: &scan::Progress, started: Instant) -> ProgressEvent {
    ProgressEvent {
        files: p.files.load(Relaxed),
        dirs: p.dirs.load(Relaxed),
        bytes: p.bytes.load(Relaxed),
        denied: p.denied.load(Relaxed),
        current: p.current.lock().clone(),
        elapsed_ms: started.elapsed().as_millis() as u64,
    }
}

#[tauri::command]
fn cancel_scan(state: State<'_, AppState>) {
    if let Some(p) = state.progress.lock().as_ref() {
        p.cancel.store(true, Relaxed);
    }
}

fn with_scan<T>(state: &State<'_, AppState>, f: impl FnOnce(&scan::Scan) -> T) -> Result<T, String> {
    state.scan.read().as_ref().map(f).ok_or_else(|| "No scan yet".to_string())
}

#[tauri::command]
fn get_summary(state: State<'_, AppState>) -> Result<query::Summary, String> {
    with_scan(&state, query::summary)
}

#[tauri::command]
fn top_folders(state: State<'_, AppState>, query: query::Query) -> Result<query::TopResult, String> {
    with_scan(&state, |s| query::top_folders(s, &query))
}

#[tauri::command]
fn folder_detail(state: State<'_, AppState>, id: u32) -> Result<query::Detail, String> {
    with_scan(&state, |s| query::detail(s, id))?.ok_or_else(|| "Unknown folder".to_string())
}

#[tauri::command]
fn get_growth(state: State<'_, AppState>) -> Option<history::Growth> {
    state.growth.lock().clone()
}

/// Moves a scanned folder to the Recycle Bin / Trash (never a permanent delete),
/// then takes it out of the scan so every view updates without rescanning.
///
/// Both the tally walk and the move touch the disk, so they run on the blocking
/// pool: a sync command would run them on Tauri's main thread and freeze the
/// window for as long as the folder takes to walk and move.
#[tauri::command]
async fn trash_folder(app: AppHandle, id: u32) -> Result<query::Summary, String> {
    // Everything the blocking work needs is copied out of the scan first: the
    // read guard must not live across the await, and `State` cannot be moved
    // into another thread.
    let (path, scanned, scanned_at, exclude) = {
        let state = app.state::<AppState>();
        let guard = state.scan.read();
        let s = guard.as_ref().ok_or("No scan yet")?;
        if id == 0 || id as usize >= s.nodes.len() || s.nodes[id as usize].removed {
            return Err("That folder is no longer in the scan".into());
        }
        (s.path_of(id), s.nodes[id as usize].size, s.scanned_at, s.excluded.clone())
    };
    // Extensions, bytes by month, the age × type matrix and the cloud totals are
    // global — nothing on a node can un-count them, so a folder that left the disk
    // kept showing up in the Types, Age and Overview views. Tally it once, before
    // it moves: one metadata walk of that folder, not a rescan of the root.
    //
    // The walk is bucketed against the scan's own `scanned_at`, never `now_unix()`:
    // it rebuilds the same months[] and age buckets the scan filled, so a folder
    // trashed after a month boundary still lands where the scan counted it.
    //
    // Exclusions are the scan's list for the same reason: a skipped folder inside
    // this one was never added to the totals, so the tally must skip it too.
    //
    // Hard links: this walk dedups them against itself only, while the scan
    // deduped across every root — a link whose twin sits outside this folder was
    // counted under the twin's path, so its bytes can come off twice. Noted, not
    // fixed: see `Scan::subtract_trashed`.
    let walk_path = path.clone();
    let tally = tauri::async_runtime::spawn_blocking(move || {
        let gone = scan::run(std::slice::from_ref(&walk_path), &exclude, &scan::Progress::new(), scanned_at);
        trash::delete(&walk_path)
            .map_err(|e| format!("Could not move {walk_path} to the trash: {e}"))?;
        Ok::<scan::Scan, String>(gone)
    })
    .await
    .map_err(|e| format!("Could not move {path} to the trash: {e}"))??;

    let state = app.state::<AppState>();
    let mut guard = state.scan.write();
    let s = guard.as_mut().ok_or("No scan yet")?;
    // A rescan can finish while the folder is being walked and moved; if the tree
    // was replaced, this id no longer means this folder and the new scan is
    // already right.
    if (id as usize) < s.nodes.len() && !s.nodes[id as usize].removed && s.path_of(id) == path {
        s.remove(id);
        // If the folder changed size since the scan, the fresh tally is not what
        // the scan counted; leave the totals alone rather than skew them.
        if let Some(on_disk) = tally.nodes.first().map(|n| n.size) {
            if scan::Scan::comparable_tally(scanned, on_disk) {
                s.subtract_trashed(&tally);
            }
        }
    }
    Ok(query::summary(s))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            list_drives,
            start_scan,
            cancel_scan,
            get_summary,
            top_folders,
            folder_detail,
            get_growth,
            trash_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
