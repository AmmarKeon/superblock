//! Scan snapshots on disk, so the app can show what grew or shrank between scans.
//!
//! Layout: `<app data>/snapshots/<root key>/index.json` (one line per scan) and
//! `<root key>/<unix secs>.json` (folder path → bytes, folders ≥ 1 MiB only).

use crate::scan::Scan;
use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::fs;
use std::path::{Path, PathBuf};

const MIN_FOLDER: u64 = 1 << 20;
const MAX_FOLDERS: usize = 200_000;
const KEEP_SNAPSHOTS: usize = 30;

#[derive(Serialize, Deserialize, Clone)]
pub struct IndexEntry {
    pub at: i64,
    pub total: u64,
    pub files: u64,
    pub dirs: u64,
}

#[derive(Serialize, Deserialize)]
struct Snapshot {
    at: i64,
    root: String,
    total: u64,
    folders: Vec<(String, u64)>,
}

#[derive(Serialize, Clone)]
pub struct GrowthRow {
    pub path: String,
    pub before: u64,
    pub after: u64,
    pub delta: i64,
}

#[derive(Serialize, Clone)]
pub struct Growth {
    pub prev_at: Option<i64>,
    pub prev_total: u64,
    pub total: u64,
    pub grew: u64,
    pub shrank: u64,
    pub new_folders: u64,
    pub gone_folders: u64,
    pub rows: Vec<GrowthRow>,
    pub history: Vec<IndexEntry>,
}

fn root_key(root: &str) -> String {
    // Case-insensitive on Windows so C:\Foo and c:\foo share one history.
    let norm = if cfg!(windows) { root.to_lowercase() } else { root.to_string() };
    let mut h = DefaultHasher::new();
    norm.hash(&mut h);
    let safe: String = norm.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect();
    // Keep directory names short: the hash carries uniqueness, the tail keeps them readable.
    let tail: String = safe.chars().rev().take(48).collect::<Vec<_>>().into_iter().rev().collect();
    format!("{tail}-{:016x}", h.finish())
}

fn dir_for(base: &Path, root: &str) -> PathBuf {
    base.join("snapshots").join(root_key(root))
}

fn folder_sizes(scan: &Scan) -> Vec<(String, u64)> {
    let mut ids: Vec<u32> = (0..scan.nodes.len() as u32)
        .filter(|&i| scan.nodes[i as usize].size >= MIN_FOLDER)
        .collect();
    if ids.len() > MAX_FOLDERS {
        ids.select_nth_unstable_by(MAX_FOLDERS, |&a, &b| {
            scan.nodes[b as usize].size.cmp(&scan.nodes[a as usize].size)
        });
        ids.truncate(MAX_FOLDERS);
    }
    ids.into_iter().map(|i| (scan.path_of(i), scan.nodes[i as usize].size)).collect()
}

fn parent_of(path: &str) -> Option<String> {
    let trimmed = path.trim_end_matches(['\\', '/']);
    let cut = trimmed.rfind(['\\', '/'])?;
    let mut p = trimmed[..cut].to_string();
    if p.is_empty() {
        return None;
    }
    if p.ends_with(':') {
        p.push('\\');
    }
    Some(p)
}

fn read_index(dir: &Path) -> Vec<IndexEntry> {
    fs::read(dir.join("index.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

/// Compares the scan with the previous snapshot of the same root, then saves it.
pub fn record(base: &Path, scan: &Scan) -> Growth {
    let dir = dir_for(base, &scan.root);
    let _ = fs::create_dir_all(&dir);
    let mut index = read_index(&dir);
    let current = folder_sizes(scan);
    let root = &scan.nodes[0];

    let prev: Option<Snapshot> = index
        .last()
        .and_then(|e| fs::read(dir.join(format!("{}.json", e.at))).ok())
        .and_then(|b| serde_json::from_slice(&b).ok());

    let mut growth = Growth {
        prev_at: prev.as_ref().map(|p| p.at),
        prev_total: prev.as_ref().map(|p| p.total).unwrap_or(0),
        total: root.size,
        grew: 0,
        shrank: 0,
        new_folders: 0,
        gone_folders: 0,
        rows: Vec::new(),
        history: Vec::new(),
    };

    if let Some(prev) = &prev {
        let before: HashMap<&str, u64> = prev.folders.iter().map(|(p, s)| (p.as_str(), *s)).collect();
        let after: HashMap<&str, u64> = current.iter().map(|(p, s)| (p.as_str(), *s)).collect();
        let mut deltas: HashMap<&str, (u64, u64)> = HashMap::new();
        for (p, &a) in &after {
            let b = before.get(p).copied().unwrap_or(0);
            if b == 0 {
                growth.new_folders += 1;
            }
            deltas.insert(p, (b, a));
        }
        for (p, &b) in &before {
            if !after.contains_key(p) {
                growth.gone_folders += 1;
                deltas.insert(p, (b, 0));
            }
        }
        // For each folder, the largest same-direction change among its children.
        let mut child_max: HashMap<String, (i64, i64)> = HashMap::new();
        for (p, (b, a)) in &deltas {
            let d = *a as i64 - *b as i64;
            if let Some(parent) = parent_of(p) {
                let e = child_max.entry(parent).or_insert((0, 0));
                if d > 0 {
                    e.0 = e.0.max(d);
                } else {
                    e.1 = e.1.min(d);
                }
            }
        }
        let mut rows: Vec<GrowthRow> = Vec::new();
        for (p, (b, a)) in deltas {
            let d = a as i64 - b as i64;
            if d.unsigned_abs() < MIN_FOLDER {
                continue;
            }
            // Skip a parent whose change is mostly one child's change; show the child.
            let (up, down) = child_max.get(p).copied().unwrap_or((0, 0));
            let explained = if d > 0 { up as f64 >= d as f64 * 0.8 } else { (down as f64) <= d as f64 * 0.8 };
            if explained {
                continue;
            }
            if d > 0 {
                growth.grew += d as u64;
            } else {
                growth.shrank += d.unsigned_abs();
            }
            rows.push(GrowthRow { path: p.to_string(), before: b, after: a, delta: d });
        }
        rows.sort_unstable_by(|x, y| y.delta.unsigned_abs().cmp(&x.delta.unsigned_abs()));
        rows.truncate(300);
        growth.rows = rows;
    }

    let snap = Snapshot { at: scan.scanned_at, root: scan.root.clone(), total: root.size, folders: current };
    if let Ok(bytes) = serde_json::to_vec(&snap) {
        // A same-second rescan supersedes the previous entry instead of colliding with it:
        // both snapshots would otherwise share one file and Growth would compare a scan to itself.
        if index.last().is_some_and(|e| e.at == snap.at) {
            index.pop();
        }
        let _ = fs::write(dir.join(format!("{}.json", snap.at)), bytes);
        index.push(IndexEntry { at: snap.at, total: root.size, files: root.files, dirs: root.dirs });
    }
    // Keep the index forever (it is tiny) but only the newest folder snapshots.
    if index.len() > KEEP_SNAPSHOTS {
        for old in &index[..index.len() - KEEP_SNAPSHOTS] {
            let _ = fs::remove_file(dir.join(format!("{}.json", old.at)));
        }
    }
    let _ = fs::write(dir.join("index.json"), serde_json::to_vec(&index).unwrap_or_default());
    growth.history = index;
    growth
}
