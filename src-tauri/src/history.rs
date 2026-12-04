//! Scan snapshots on disk, so the app can show what grew or shrank between scans.
//!
//! Layout: `<app data>/snapshots/<root key>/index.json` (one line per scan) and
//! `<root key>/<unix secs>.json` (folder path → bytes, folders ≥ 1 MiB only).

use crate::fsys::SEP;
use crate::scan::Scan;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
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
    root.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect()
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

/// The containing folder of a path written by `Scan::path_of`, which joins with
/// the platform separator `crate::fsys::SEP`.
///
/// Only `SEP` splits: on unix `\` and `:` are ordinary filename characters, so
/// treating them as separators would invent folders that do not exist.
fn parent_of(path: &str) -> Option<String> {
    let path = path.trim_end_matches(SEP);
    let cut = path.rfind(SEP)?;
    let mut p = path[..cut].to_string();
    #[cfg(windows)]
    if p.ends_with(':') {
        // "C:" is a drive root: its children belong under "C:\".
        p.push(SEP);
    }
    if p.is_empty() {
        // "/" trimmed to "": the parent of a top-level unix folder is the root.
        p.push(SEP);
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::Node;

    const MIB: u64 = 1 << 20;

    /// A root with one nested chain `a/b`, so the parent/child suppression has
    /// something to suppress. `size` is the same for the whole chain: the growth
    /// all happens at the deepest folder.
    fn chain_scan(root_name: &str, size: u64, at: i64) -> Scan {
        let node = |name: &str, parent: u32, depth: u16, size: u64| Node {
            name: name.to_string(),
            parent,
            depth,
            size,
            ..Default::default()
        };
        Scan {
            roots: vec![root_name.to_string()],
            root: root_name.to_string(),
            excluded: Vec::new(),
            nodes: vec![node(root_name, u32::MAX, 0, size), node("a", 0, 1, size), node("b", 1, 2, size)],
            exts: HashMap::new(),
            months: vec![0; crate::scan::MONTHS],
            months_older: 0,
            age_cat: [[0; 9]; 6],
            cloud_bytes: 0,
            cloud_files: 0,
            denied: 0,
            scanned_at: at,
            duration_ms: 0,
        }
    }

    fn scratch(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("superblock-history-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// The bug this pins: `parent_of` only knew `\`, so on macOS and Linux no
    /// parent ever matched and every ancestor of a growing folder was reported
    /// as its own change — inflating the "Added" figure by the whole chain.
    ///
    /// Unix only: the scan is rooted at "/", and `path_of` joins with `SEP`, so
    /// on Windows the same fixture would produce `/\a\b`; the `#[cfg(windows)]`
    /// twin below covers that platform.
    #[cfg(unix)]
    #[test]
    fn growth_attributes_an_increase_to_the_deepest_folder() {
        let base = scratch("grow");
        let before = chain_scan("/", 10 * MIB, 1_000);
        let after = chain_scan("/", 30 * MIB, 2_000);

        record(&base, &before);
        let growth = record(&base, &after);

        assert_eq!(growth.grew, 20 * MIB, "the increase must be counted once");
        assert_eq!(growth.rows.len(), 1, "only the deepest change is listed");
        assert_eq!(growth.rows[0].path, scan_path("/", &["a", "b"]));
        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn parent_of_nests_platform_paths() {
        assert_eq!(parent_of("/home/u/big").as_deref(), Some("/home/u"));
        assert_eq!(parent_of("/home").as_deref(), Some("/"));
        assert_eq!(parent_of("/").as_deref(), None);
        // ':' and '\' are ordinary characters in a unix filename, not separators.
        assert_eq!(parent_of("/mnt/backup:/x").as_deref(), Some("/mnt/backup:"));
        assert_eq!(parent_of(r"/data/a\b").as_deref(), Some("/data"));
    }

    #[cfg(windows)]
    #[test]
    fn parent_of_nests_windows_paths() {
        assert_eq!(parent_of(r"C:\Users\big").as_deref(), Some(r"C:\Users"));
        assert_eq!(parent_of(r"C:\Users").as_deref(), Some(r"C:\"));
        assert_eq!(parent_of(r"C:\").as_deref(), None);
    }

    /// The path a scan gives a folder, using the platform separator.
    #[cfg(unix)]
    fn scan_path(root: &str, parts: &[&str]) -> String {
        let mut s = root.trim_end_matches('/').to_string();
        for p in parts {
            if !s.ends_with('/') {
                s.push('/');
            }
            s.push_str(p);
        }
        if s.is_empty() {
            "/".to_string()
        } else {
            s
        }
    }

    #[cfg(windows)]
    #[test]
    fn growth_attributes_an_increase_to_the_deepest_folder_on_windows() {
        let base = scratch("grow-win");
        let before = chain_scan(r"C:\", 10 * MIB, 1_000);
        let after = chain_scan(r"C:\", 30 * MIB, 2_000);

        record(&base, &before);
        let growth = record(&base, &after);

        assert_eq!(growth.grew, 20 * MIB);
        assert_eq!(growth.rows.len(), 1);
        assert_eq!(growth.rows[0].path, r"C:\a\b");
        let _ = fs::remove_dir_all(&base);
    }
}
