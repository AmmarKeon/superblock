//! Scan snapshots on disk, so the app can show what grew or shrank between scans.
//!
//! Layout: `<app data>/snapshots/<root key>/index.json` (one line per scan) and
//! `<root key>/<unix secs>.json` (folder path → bytes, folders ≥ 1 MiB only).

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

/// FNV-1a, 64-bit. A target's history folder name must never change between builds,
/// so this is a fixed algorithm, not `DefaultHasher`: its output may change with any
/// Rust release, which would silently orphan every user's history.
fn fnv1a(s: &str) -> u64 {
    s.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3))
}

/// The history folder name for a scan target: a readable tail plus a stable hash,
/// so different targets never share a folder. Case-insensitive on Windows.
fn root_key(root: &str) -> String {
    let norm = if cfg!(windows) { root.to_lowercase() } else { root.to_string() };
    let safe: String = norm.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect();
    let tail: String = safe.chars().rev().take(48).collect::<Vec<_>>().into_iter().rev().collect();
    format!("{tail}-{:016x}", fnv1a(&norm))
}

/// The folder name 1.0.0 used: every non-alphanumeric character replaced with `_`.
/// Different targets could collide in it, which is why it was replaced.
fn legacy_key(root: &str) -> String {
    root.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect()
}

/// The history folder for a target. History saved by 1.0.0 is moved to the new name
/// the first time, so upgrading never empties anyone's Growth tab.
fn dir_for(base: &Path, root: &str) -> PathBuf {
    let snapshots = base.join("snapshots");
    let dir = snapshots.join(root_key(root));
    let legacy = snapshots.join(legacy_key(root));
    if !dir.exists() && legacy.is_dir() {
        let _ = fs::rename(&legacy, &dir);
    }
    dir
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

/// The containing folder of a path written by `Scan::path_of`, which joins with the
/// platform separator. Only that separator splits: on macOS and Linux `\` and `:` are
/// ordinary filename characters.
fn parent_of(path: &str) -> Option<String> {
    let sep = crate::fsys::SEP;
    let trimmed = path.trim_end_matches(sep);
    if trimmed.is_empty() {
        return None; // the unix root itself
    }
    let cut = trimmed.rfind(sep)?;
    let p = &trimmed[..cut];
    if p.is_empty() {
        return Some(sep.to_string()); // "/home" sits in "/"
    }
    if cfg!(windows) && p.ends_with(':') {
        return Some(format!("{p}{sep}")); // "C:\Users" sits in "C:\"
    }
    Some(p.to_string())
}

fn read_index(dir: &Path) -> Vec<IndexEntry> {
    fs::read(dir.join("index.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

/// Growth between the scan and the newest snapshot taken before it (`history` left empty).
fn diff(dir: &Path, index: &[IndexEntry], current: &[(String, u64)], scan: &Scan) -> Growth {
    let root = &scan.nodes[0];
    let prev: Option<Snapshot> = index
        .iter()
        .rev()
        .find(|e| e.at < scan.scanned_at)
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
    growth
}

/// Compares the scan with the previous snapshot of the same root, without saving anything.
/// `history` lists the snapshots already on disk. Used by the command line, which only
/// writes history from `superblock scan`.
pub fn compare(base: &Path, scan: &Scan) -> Growth {
    let dir = dir_for(base, &scan.root);
    let index = read_index(&dir);
    let mut growth = diff(&dir, &index, &folder_sizes(scan), scan);
    growth.history = index;
    growth
}

/// Compares the scan with the previous snapshot of the same root, then saves it.
pub fn record(base: &Path, scan: &Scan) -> Growth {
    let dir = dir_for(base, &scan.root);
    let _ = fs::create_dir_all(&dir);
    let mut index = read_index(&dir);
    let current = folder_sizes(scan);
    let root = &scan.nodes[0];
    let mut growth = diff(&dir, &index, &current, scan);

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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fsys::SEP;
    use crate::scan::{Node, AGES, CATS, MONTHS};

    const MIB: u64 = 1 << 20;

    /// A scan of `root` holding one chain `a/b`, all the same size, so any growth
    /// happens in the deepest folder and the parents only pass it up.
    fn chain(root: &str, size: u64, at: i64) -> Scan {
        let node = |name: &str, parent: u32, depth: u16| Node { name: name.into(), parent, depth, size, ..Default::default() };
        Scan {
            roots: vec![root.into()],
            root: root.into(),
            excluded: Vec::new(),
            nodes: vec![node(root, u32::MAX, 0), node("a", 0, 1), node("b", 1, 2)],
            exts: HashMap::new(),
            months: vec![0; MONTHS],
            months_older: 0,
            age_cat: [[0; CATS]; AGES],
            used_age_cat: [[0; CATS]; AGES],
            used_sources: Vec::new(),
            cloud_bytes: 0,
            cloud_files: 0,
            denied: 0,
            scanned_at: at,
            duration_ms: 0,
            files: Vec::new(),
            index_min: 0,
        }
    }

    fn scratch(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("superblock-test-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Growth must name the deepest folder that changed, once, and count the change once.
    fn assert_counted_once(root: &str) {
        let base = scratch("grow");
        record(&base, &chain(root, 10 * MIB, 1_000));
        let g = record(&base, &chain(root, 30 * MIB, 2_000));
        let _ = fs::remove_dir_all(&base);
        assert_eq!(g.grew, 20 * MIB, "the increase is counted once, not once per parent");
        assert_eq!(g.rows.len(), 1, "only the deepest folder is listed");
        let expected = format!("{}{SEP}a{SEP}b", root.trim_end_matches(SEP));
        assert_eq!(g.rows[0].path, expected);
    }

    #[cfg(unix)]
    #[test]
    fn growth_counts_a_change_once_unix() {
        assert_counted_once("/");
        assert_counted_once("/home/me");
    }

    #[cfg(windows)]
    #[test]
    fn growth_counts_a_change_once_windows() {
        assert_counted_once(r"C:\");
        assert_counted_once(r"C:\Users\me");
    }

    #[cfg(unix)]
    #[test]
    fn parent_of_unix() {
        assert_eq!(parent_of("/home/u/big").as_deref(), Some("/home/u"));
        assert_eq!(parent_of("/home").as_deref(), Some("/"), "top-level folders sit in the root");
        assert_eq!(parent_of("/"), None);
        assert_eq!(parent_of("/mnt/backup:/x").as_deref(), Some("/mnt/backup:"), "':' is an ordinary character");
        assert_eq!(parent_of(r"/data/a\b").as_deref(), Some("/data"), r"'\' is an ordinary character");
    }

    #[cfg(windows)]
    #[test]
    fn parent_of_windows() {
        assert_eq!(parent_of(r"C:\Users\big").as_deref(), Some(r"C:\Users"));
        assert_eq!(parent_of(r"C:\Users").as_deref(), Some(r"C:\"));
        assert_eq!(parent_of(r"C:\"), None);
    }

    #[test]
    fn compare_reads_history_without_writing() {
        let base = scratch("compare");
        let root = if cfg!(windows) { r"C:\Data" } else { "/data" };
        record(&base, &chain(root, 10 * MIB, 1_000));
        let later = chain(root, 30 * MIB, 2_000);
        let g = compare(&base, &later);
        let again = compare(&base, &later);
        // A scan already in history compares with the one before it, not with itself.
        record(&base, &later);
        let saved = compare(&base, &later);
        let _ = fs::remove_dir_all(&base);
        assert_eq!(g.prev_at, Some(1_000));
        assert_eq!(g.grew, 20 * MIB);
        assert_eq!(again.history.len(), 1, "compare saves nothing");
        assert_eq!(saved.prev_at, Some(1_000));
        assert_eq!(saved.grew, 20 * MIB);
    }

    #[test]
    fn history_folder_names_are_stable_and_distinct() {
        // Pinned values: if these change, every user's history folder moves.
        assert_eq!(fnv1a(""), 0xcbf2_9ce4_8422_2325);
        assert_eq!(fnv1a("a"), 0xaf63_dc4c_8601_ec8c);
        // 1.0.0 mapped both of these to the same folder name.
        assert_eq!(legacy_key("/a b"), legacy_key("/a_b"));
        assert_ne!(root_key("/a b"), root_key("/a_b"));
    }

    #[test]
    fn history_from_1_0_0_is_kept() {
        let base = scratch("legacy");
        let root = if cfg!(windows) { r"C:\" } else { "/" };
        let old = base.join("snapshots").join(legacy_key(root));
        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("index.json"), b"[]").unwrap();
        let dir = dir_for(&base, root);
        let moved = dir.join("index.json").exists() && !old.exists();
        let _ = fs::remove_dir_all(&base);
        assert!(moved, "the 1.0.0 folder is renamed to the new name");
    }
}
