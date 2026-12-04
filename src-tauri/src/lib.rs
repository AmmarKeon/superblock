use superblock_core::sources as dl;
use superblock_core::{fsys, history, query, scan};

use parking_lot::{Mutex, RwLock};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

/// One finished scan, kept in memory until the app closes.
struct Cached {
    scan: scan::Scan,
    growth: Option<history::Growth>,
    /// Download sources read this session (issue #7), filled on demand. Memory only.
    sources: Arc<Mutex<dl::Index>>,
}

/// Every scan made since the app started, by scan target, so going back to a target
/// already scanned this session is instant. Nothing here is written to disk: closing
/// the app frees it all. Snapshots for Growth are the only scan data that persists.
#[derive(Default)]
struct AppState {
    scans: RwLock<HashMap<String, Cached>>,
    /// The target the tabs are showing.
    current: RwLock<Option<String>>,
    progress: Mutex<Option<Arc<scan::Progress>>>,
    busy: AtomicBool,
    /// The running whole-scan download-source pass, if any.
    source_pass: Mutex<Option<Arc<dl::PassProgress>>>,
}

/// A target scanned this session, for the sidebar.
#[derive(Serialize)]
struct CachedInfo {
    key: String,
    scanned_at: i64,
    duration_ms: u64,
    total: u64,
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

/// Clears the scan `busy` flag when the scan thread exits, on every path:
/// completion, cancellation, early return, or (in dev builds) a panic in the scanner.
/// Release builds use `panic = "abort"`, so there a panic ends the app instead; the
/// guard still covers every normal exit path.
struct BusyGuard {
    app: AppHandle,
}

impl Drop for BusyGuard {
    fn drop(&mut self) {
        self.app.state::<AppState>().busy.store(false, Relaxed);
    }
}

/// The one place a scan target's key is normalised. Every command that takes a key
/// goes through this, so the same target always finds the same cached scan.
/// Windows paths ignore case; macOS and Linux keys stay exact. The frontend applies
/// the same rule (`targetKey` in src/lib/ui.tsx) before looking keys up.
fn target_key(key: &str) -> String {
    if cfg!(windows) { key.to_lowercase() } else { key.to_string() }
}

#[tauri::command]
fn start_scan(app: AppHandle, state: State<'_, AppState>, key: String, roots: Vec<String>, exclude: Vec<String>) -> Result<(), String> {
    if key.is_empty() {
        return Err("Nothing to scan".into());
    }
    // One target, one entry: normalize the key the same way paths are normalized,
    // so the same folder scanned twice replaces its entry instead of doubling memory.
    let key = target_key(&key);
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
        let _busy = BusyGuard { app: app.clone() };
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

        // Only catches in dev builds (release aborts on panic, see BusyGuard).
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| scan::run(&roots, &exclude, &progress)));
        // Always release the ticker: a panicking scan must not leave it emitting forever.
        done.store(true, Relaxed);
        let _ = ticker.join();

        let Ok(result) = result else {
            eprintln!("scan thread panicked; treating the scan as cancelled");
            let _ = app.emit("scan-cancelled", ());
            return;
        };

        let state = app.state::<AppState>();
        if progress.cancel.load(Relaxed) {
            let _ = app.emit("scan-cancelled", ());
            return;
        }
        let growth = app.path().app_data_dir().map(|dir| history::record(&dir, &result)).ok();
        let summary = query::summary(&result);
        // A rescan replaces the earlier result for the same target.
        state.scans.write().insert(key.clone(), Cached { scan: result, growth, sources: Default::default() });
        *state.current.write() = Some(key);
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
    let key = state.current.read().clone().ok_or("No scan yet")?;
    state.scans.read().get(&key).map(|c| f(&c.scan)).ok_or_else(|| "No scan yet".to_string())
}

/// Shows a target scanned earlier this session, without scanning it again.
/// None when it hasn't been scanned since the app started.
#[tauri::command]
fn open_scan(state: State<'_, AppState>, key: String) -> Option<query::Summary> {
    let key = target_key(&key);
    let summary = state.scans.read().get(&key).map(|c| query::summary(&c.scan))?;
    *state.current.write() = Some(key);
    Some(summary)
}

#[tauri::command]
fn cached_scans(state: State<'_, AppState>) -> Vec<CachedInfo> {
    state
        .scans
        .read()
        .iter()
        .map(|(key, c)| CachedInfo {
            key: key.clone(),
            scanned_at: c.scan.scanned_at,
            duration_ms: c.scan.duration_ms,
            total: c.scan.nodes.first().map(|n| n.size).unwrap_or(0),
        })
        .collect()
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
    let key = state.current.read().clone()?;
    state.scans.read().get(&key).and_then(|c| c.growth.clone())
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
    // into another thread. The key is pinned too, so switching targets while the
    // folder moves still updates the scan it came from.
    let (key, path, scanned, scanned_at, exclude) = {
        let state = app.state::<AppState>();
        // A completing scan replaces the whole result; mutating mid-scan would be overwritten.
        if state.busy.load(Relaxed) {
            return Err("A scan is running".to_string());
        }
        let key = state.current.read().clone().ok_or("No scan yet")?;
        let scans = state.scans.read();
        let s = &scans.get(&key).ok_or("No scan yet")?.scan;
        if id == 0 || id as usize >= s.nodes.len() || s.nodes[id as usize].removed {
            return Err("That folder is no longer in the scan".into());
        }
        (key, s.path_of(id), s.nodes[id as usize].size, s.scanned_at, s.excluded.clone())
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
        let gone = scan::run_at(std::slice::from_ref(&walk_path), &exclude, &scan::Progress::new(), scanned_at);
        trash::delete(&walk_path)
            .map_err(|e| format!("Could not move {walk_path} to the trash: {e}"))?;
        Ok::<scan::Scan, String>(gone)
    })
    .await
    .map_err(|e| format!("Could not move {path} to the trash: {e}"))??;

    let state = app.state::<AppState>();
    let mut scans = state.scans.write();
    // Other targets that overlap the folder (All drives, its drive, a folder inside it)
    // still count it. Forget them, so opening one asks to scan instead of showing stale data.
    scans.retain(|k, c| k == &key || !c.scan.roots.iter().any(|r| overlaps(r, &path)));
    let c = scans.get_mut(&key).ok_or("No scan yet")?;
    let s = &mut c.scan;
    // A rescan can finish while the folder is being walked and moved; if the tree
    // was replaced, this id no longer means this folder and the new scan is
    // already right.
    if (id as usize) < s.nodes.len() && !s.nodes[id as usize].removed && s.path_of(id) == path {
        let span = s.nodes[id as usize].span;
        s.remove(id);
        c.sources.lock().remove_subtree(id, span);
        // If the folder changed size since the scan, the fresh tally is not what
        // the scan counted; leave the totals alone rather than skew them.
        if let Some(on_disk) = tally.nodes.first().map(|n| n.size) {
            if scan::Scan::comparable_tally(scanned, on_disk) {
                c.scan.subtract_trashed(&tally);
            }
        }
    }
    Ok(query::summary(&c.scan))
}

/// True when one path contains the other (or they are the same).
fn overlaps(root: &str, path: &str) -> bool {
    let (a, b) = (fsys::norm_key(root), fsys::norm_key(path));
    // Only the platform separator splits: on macOS and Linux '\' is a filename character.
    let inside = |outer: &str, inner: &str| {
        let outer = outer.trim_end_matches(fsys::SEP);
        inner == outer || inner.strip_prefix(outer).is_some_and(|rest| rest.starts_with(fsys::SEP))
    };
    inside(&a, &b) || inside(&b, &a)
}

// ---------------------------------------------------------------------------
// Download sources (issue #7). Off until the user turns it on in Settings; the front end
// only calls these then. Everything stays in memory, attached to the current scan.
// ---------------------------------------------------------------------------

/// The current scan and its download-source index.
fn with_sources<T>(state: &State<'_, AppState>, f: impl FnOnce(&scan::Scan, &Arc<Mutex<dl::Index>>) -> T) -> Result<T, String> {
    let key = state.current.read().clone().ok_or("No scan yet")?;
    state.scans.read().get(&key).map(|c| f(&c.scan, &c.sources)).ok_or_else(|| "No scan yet".to_string())
}

/// Reads the download sources of the files directly in one folder (at most 5,000) on a
/// background thread, then returns everything known inside that folder.
#[tauri::command]
async fn sources_for_folder(app: AppHandle, id: u32) -> Result<dl::SourceList, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let (path, index) = with_sources(&state, |s, ix| {
            let ok = (id as usize) < s.nodes.len() && !s.nodes[id as usize].removed && !(id == 0 && s.is_multi());
            (ok.then(|| s.path_of(id)), ix.clone())
        })?;
        if let Some(path) = path {
            if !index.lock().folders.contains_key(&id) {
                // Read without holding any lock: other queries keep answering meanwhile.
                let read = dl::read_folder(&fsys::Devices::new(), &path, dl::FOLDER_CAP, &AtomicBool::new(false));
                index.lock().folders.insert(id, read);
            }
        }
        with_sources(&state, |s, ix| dl::sources(s, &ix.lock(), Some(id), 8))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize, Clone)]
struct SourceProgress {
    folders_done: u64,
    folders_total: u64,
    files_checked: u64,
    found: u64,
    elapsed_ms: u64,
    cancelled: bool,
}

fn source_snapshot(p: &dl::PassProgress, started: Instant) -> SourceProgress {
    SourceProgress {
        folders_done: p.folders_done.load(Relaxed),
        folders_total: p.folders_total.load(Relaxed),
        files_checked: p.files_checked.load(Relaxed),
        found: p.found.load(Relaxed),
        elapsed_ms: started.elapsed().as_millis() as u64,
        cancelled: p.cancel.load(Relaxed),
    }
}

/// The opt-in pass over the whole current scan, skipping system folders. Emits
/// `source-progress` every 150 ms and `source-done` at the end (`cancelled` set when stopped).
#[tauri::command]
fn start_source_scan(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mut slot = state.source_pass.lock();
    if slot.is_some() {
        return Err("Already finding download sources".into());
    }
    let index = with_sources(&state, |_, ix| ix.clone())?;
    let progress = Arc::new(dl::PassProgress::default());
    *slot = Some(progress.clone());
    drop(slot);
    index.lock().pass = dl::PassState::Running;
    std::thread::spawn(move || {
        let started = Instant::now();
        let state = app.state::<AppState>();
        // The folder list is built under the read lock, which is then let go: reading
        // files takes a while and must not hold up scans or other queries.
        let folders = with_sources(&state, |s, ix| dl::pass_folders(s, &ix.lock())).unwrap_or_default();
        let done = Arc::new(AtomicBool::new(false));
        let ticker = {
            let (app, progress, done) = (app.clone(), progress.clone(), done.clone());
            std::thread::spawn(move || {
                while !done.load(Relaxed) {
                    let _ = app.emit("source-progress", source_snapshot(&progress, started));
                    std::thread::sleep(Duration::from_millis(150));
                }
            })
        };
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| dl::run_pass(&folders, &progress, &index)));
        done.store(true, Relaxed);
        let _ = ticker.join();
        let cancelled = result.is_err() || progress.cancel.load(Relaxed);
        if result.is_err() {
            progress.cancel.store(true, Relaxed);
        }
        index.lock().pass = if cancelled { dl::PassState::Cancelled } else { dl::PassState::Done };
        let _ = app.emit("source-done", source_snapshot(&progress, started));
        let mut slot = state.source_pass.lock();
        if slot.as_ref().is_some_and(|p| Arc::ptr_eq(p, &progress)) {
            *slot = None;
        }
    });
    Ok(())
}

#[tauri::command]
fn cancel_source_scan(state: State<'_, AppState>) {
    if let Some(p) = state.source_pass.lock().as_ref() {
        p.cancel.store(true, Relaxed);
    }
}

/// Turning the setting off: stops the pass and forgets every source read this session.
#[tauri::command]
fn clear_sources(state: State<'_, AppState>) {
    if let Some(p) = state.source_pass.lock().take() {
        p.cancel.store(true, Relaxed);
    }
    for c in state.scans.read().values() {
        *c.sources.lock() = dl::Index::default();
    }
}

/// Every download source read inside `within` (the whole scan when absent), biggest first.
#[tauri::command]
fn sources(state: State<'_, AppState>, within: Option<u32>, limit: Option<usize>) -> Result<dl::SourceList, String> {
    with_sources(&state, |s, ix| dl::sources(s, &ix.lock(), within, limit.unwrap_or(500)))
}

/// The files from one download source inside `within`, biggest first.
#[tauri::command]
fn source_files(state: State<'_, AppState>, domain: String, kind: dl::Kind, within: Option<u32>, limit: Option<usize>) -> Result<Vec<dl::SourceFile>, String> {
    with_sources(&state, |s, ix| dl::source_files(s, &ix.lock(), &domain, kind, within, limit.unwrap_or(500)))
}

/// The full recorded address of one file. Only called when the user copies it.
#[tauri::command]
fn source_address(state: State<'_, AppState>, folder: u32, name: String) -> Result<Option<String>, String> {
    with_sources(&state, |_, ix| dl::source_address(&ix.lock(), folder, &name))
}

/// Whether the updater can replace this copy in place. On Linux only the AppImage can
/// (it sets APPIMAGE); .deb and .rpm installs belong to the package manager, so the
/// banner offers the release page instead.
#[tauri::command]
fn can_self_update() -> bool {
    !cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_some()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // The updater is the only part of Superblock that uses the network (issue #11).
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            list_drives,
            start_scan,
            cancel_scan,
            get_summary,
            top_folders,
            folder_detail,
            get_growth,
            trash_folder,
            open_scan,
            cached_scans,
            sources_for_folder,
            start_source_scan,
            cancel_source_scan,
            clear_sources,
            sources,
            source_files,
            source_address,
            can_self_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::overlaps;

    #[cfg(windows)]
    #[test]
    fn overlapping_targets_windows() {
        assert!(overlaps(r"C:\", r"C:\Users\me\Videos"), "a drive holds its folders");
        assert!(overlaps(r"C:\Users\me\Videos\Old", r"C:\Users\me\Videos"), "a scanned folder inside the trashed one");
        assert!(overlaps(r"c:\users", r"C:\Users"), "case does not matter on Windows");
        assert!(!overlaps(r"D:\", r"C:\Users"), "another drive");
        assert!(!overlaps(r"C:\Users\me\Videos2", r"C:\Users\me\Videos"), "a sibling with a longer name");
        // Mixed separators never reach here on Windows: normalize_root turns '/' into '\'.
        assert!(overlaps(r"C:\Users\me\Videos\", r"C:\Users\me\Videos\Old"), "trailing separators do not matter");
    }

    #[cfg(unix)]
    #[test]
    fn overlapping_targets_unix() {
        assert!(overlaps("/", "/home/me/Videos"));
        assert!(overlaps("/home/me/Videos/Old", "/home/me/Videos"));
        assert!(!overlaps("/mnt/data", "/home/me"));
        assert!(!overlaps("/home/me/Videos2", "/home/me/Videos"));
        assert!(overlaps("/home/me/Videos/", "/home/me/Videos/Old"), "trailing separators do not matter");
    }
}
