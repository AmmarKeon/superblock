//! Duplicate finding: files with identical contents, wherever they are in the scan.
//!
//! This is the one place Superblock reads file contents, and only when the user asks
//! (the Duplicates tab's "Find duplicates"). A normal scan never opens a file.
//!
//! How it narrows the work, cheapest test first:
//! 1. Same size. Only files of equal size can be identical, which rules out most files
//!    without reading a byte. Files under the minimum size are not in the scan's file
//!    index at all.
//! 2. Not the same file twice. Hard links (same volume and file ID, or inode) and macOS
//!    clones share one copy on disk already, so they collapse into one unit that lists
//!    its other names; cloud-only placeholders are never read (reading would download them).
//! 3. First and last 64 KB. Most look-alikes differ there.
//! 4. The whole file, with BLAKE3. Equal hashes of equal-size files: a duplicate set.
//!
//! Reads are read-only (`fsys::open_for_hash`), one reader per spinning disk and several
//! per SSD, with the disks running side by side. Cancelling keeps every set already
//! confirmed and marks the result partial.

use crate::fsys::{self, SEP};
use crate::scan::{category, ext_of, Scan, CATS};
use blake3::Hasher;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, AtomicUsize, Ordering::Relaxed};

/// How much of the start and of the end of a file the first comparison reads.
pub const PARTIAL: u64 = 64 * 1024;
const BUF: usize = 1 << 20;

/// The sizes the Duplicates tab offers as a minimum.
pub const MIN_SIZES: [u64; 4] = [64 << 10, 1 << 20, 10 << 20, 100 << 20];

// ---------------------------------------------------------------------------
// Input: what the search needs from a scan, copied out so the scan stays free.

#[derive(Clone, Debug)]
pub struct Candidate {
    pub node: u32,
    pub name: Box<str>,
    pub path: String,
    pub size: u64,
    pub mtime: i64,
    pub file_id: u128,
    pub multi_link: bool,
    pub cloud: bool,
    /// Index into `Input::roots` of the scanned location holding the file.
    pub root: usize,
}

pub struct Input {
    pub roots: Vec<String>,
    pub min_size: u64,
    pub candidates: Vec<Candidate>,
}

impl Input {
    /// Every indexed file of at least `min_size` bytes (the scan's own floor applies too).
    pub fn from_scan(scan: &Scan, min_size: u64) -> Self {
        let roots = root_of_nodes(scan);
        let candidates = scan
            .files
            .iter()
            .filter(|f| f.size >= min_size && !scan.nodes[f.node as usize].removed)
            .filter_map(|f| {
                Some(Candidate {
                    node: f.node,
                    name: f.name.clone(),
                    path: scan.file_path(f),
                    size: f.size,
                    mtime: f.mtime,
                    file_id: f.file_id,
                    multi_link: f.multi_link,
                    cloud: f.cloud,
                    root: *roots.get(f.node as usize)?,
                })
            })
            .collect();
        Self { roots: scan.roots.clone(), min_size, candidates }
    }
}

/// For every node, the index of the scanned location it sits in.
fn root_of_nodes(scan: &Scan) -> Vec<usize> {
    let mut out = vec![0usize; scan.nodes.len()];
    let multi = scan.roots.len() > 1;
    for (i, n) in scan.nodes.iter().enumerate() {
        out[i] = if i == 0 {
            0
        } else if multi && n.parent == 0 {
            scan.roots.iter().position(|r| r == &n.name).unwrap_or(0)
        } else {
            out[n.parent as usize]
        };
    }
    out
}

// ---------------------------------------------------------------------------
// Estimate

/// What a search at some minimum size would read, before the user agrees to it.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Estimate {
    /// Files that share a size with another file and so might be duplicates.
    pub files: u64,
    /// Bytes to read at most (the whole of every such file).
    pub bytes: u64,
    /// A rough upper bound on the time, by the slowest drive.
    pub seconds: u64,
    /// Cloud-only files left out, never read.
    pub cloud_skipped: u64,
}

fn profile_of_roots(roots: &[String]) -> Vec<fsys::DriveProfile> {
    roots.iter().map(|r| fsys::drive_profile(r)).collect()
}

fn threads_for(p: &fsys::DriveProfile) -> usize {
    match p.rotational {
        Some(true) => 1,
        _ => std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(2, 4),
    }
}

/// Bytes per second a drive is assumed to read at, for the estimate only.
fn speed_of(p: &fsys::DriveProfile) -> u64 {
    match p.rotational {
        Some(true) => 120 << 20,
        _ => 900 << 20,
    }
}

pub fn estimate(input: &Input) -> Estimate {
    let mut est = Estimate::default();
    let mut by_size: HashMap<u64, Vec<&Candidate>> = HashMap::new();
    for c in &input.candidates {
        if c.cloud {
            est.cloud_skipped += 1;
        } else {
            by_size.entry(c.size).or_default().push(c);
        }
    }
    let profiles = profile_of_roots(&input.roots);
    let mut per_disk: HashMap<&str, (u64, u64)> = HashMap::new();
    for group in by_size.values().filter(|g| g.len() > 1) {
        let mut seen = HashSet::new();
        let units: Vec<&&Candidate> = group.iter().filter(|c| link_key(c).is_none_or(|k| seen.insert(k))).collect();
        if units.len() < 2 {
            continue;
        }
        for c in units {
            est.files += 1;
            est.bytes += c.size;
            let p = &profiles[c.root.min(profiles.len() - 1)];
            let e = per_disk.entry(p.physical.as_str()).or_insert((0, speed_of(p)));
            e.0 += c.size;
        }
    }
    est.seconds = per_disk.values().map(|(b, s)| b / s.max(&1)).max().unwrap_or(0);
    est
}

/// Two names with the same key (on the same location) are one file on disk.
fn link_key(c: &Candidate) -> Option<(usize, u128)> {
    // Windows reports a file ID for every file (0 on FAT); macOS and Linux only matter
    // when the file has more than one name, so inode numbers of unrelated files never meet.
    let usable = c.file_id != 0 && (cfg!(windows) || c.multi_link);
    usable.then_some((c.root, c.file_id))
}

// ---------------------------------------------------------------------------
// Results

#[derive(Clone, Debug)]
pub struct Loc {
    pub node: u32,
    pub name: Box<str>,
    pub size: u64,
    pub mtime: i64,
    pub root: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AliasKind {
    /// Another name for the same file.
    Link,
    /// A copy-on-write clone that shares its blocks (APFS).
    Clone,
}

/// One physical copy of a file: its main name, plus other names that share it.
#[derive(Clone, Debug)]
pub struct Unit {
    pub main: Loc,
    pub also: Vec<(Loc, AliasKind)>,
}

#[derive(Clone, Debug)]
pub struct Set {
    pub id: u32,
    pub size: u64,
    pub cat: u8,
    pub hash: [u8; 32],
    pub units: Vec<Unit>,
}

impl Set {
    pub fn reclaimable(&self) -> u64 {
        self.size * (self.units.len() as u64).saturating_sub(1)
    }
}

/// A file with several names or clones and nothing else identical to it: it uses no
/// extra space, so it is listed apart from the duplicate sets.
#[derive(Clone, Debug)]
pub struct Linked {
    pub size: u64,
    pub unit: Unit,
}

/// A folder whose every file is duplicated, with the other folders holding the same contents.
#[derive(Clone, Debug)]
pub struct FolderGroup {
    pub id: u32,
    pub size: u64,
    pub files: u64,
    pub nodes: Vec<u32>,
}

#[derive(Clone, Debug, Default)]
pub struct Found {
    pub roots: Vec<String>,
    pub min_size: u64,
    pub scanned_at: i64,
    pub sets: Vec<Set>,
    pub linked: Vec<Linked>,
    pub folders: Vec<FolderGroup>,
    /// The search was cancelled: only sets confirmed before that are here.
    pub partial: bool,
    /// Files that could not be read (moved, locked, changed while reading).
    pub unreadable: u64,
    pub cloud_skipped: u64,
    pub bytes_read: u64,
}

// ---------------------------------------------------------------------------
// Progress

pub struct Progress {
    pub cancel: AtomicBool,
    pub bytes_total: AtomicU64,
    pub bytes_done: AtomicU64,
    pub files_total: AtomicU64,
    pub files_done: AtomicU64,
    pub sets: AtomicU64,
    /// 0 preparing, 1 first and last 64 KB, 2 whole files, 3 finishing.
    pub phase: AtomicU8,
    pub current: Mutex<String>,
}

impl Progress {
    pub fn new() -> Self {
        Self {
            cancel: AtomicBool::new(false),
            bytes_total: AtomicU64::new(0),
            bytes_done: AtomicU64::new(0),
            files_total: AtomicU64::new(0),
            files_done: AtomicU64::new(0),
            sets: AtomicU64::new(0),
            phase: AtomicU8::new(0),
            current: Mutex::new(String::new()),
        }
    }
}

impl Default for Progress {
    fn default() -> Self {
        Self::new()
    }
}

// ---------------------------------------------------------------------------
// The search

struct Work {
    unit: Unit,
    path: String,
    root: usize,
    partial: Option<[u8; 32]>,
    full: Option<[u8; 32]>,
    failed: bool,
}

/// Reads the first and last 64 KB. For a file that small the whole file is read, and the
/// result is also its full hash.
fn hash_partial(path: &str, size: u64, p: &Progress) -> std::io::Result<([u8; 32], bool)> {
    let mut f = fsys::open_for_hash(path)?;
    if f.metadata()?.len() != size {
        return Err(std::io::Error::other("changed while reading"));
    }
    let mut h = Hasher::new();
    if size <= 2 * PARTIAL {
        let mut buf = vec![0u8; size as usize];
        f.read_exact(&mut buf)?;
        h.update(&buf);
        p.bytes_done.fetch_add(size, Relaxed);
        return Ok((*h.finalize().as_bytes(), true));
    }
    let mut buf = vec![0u8; PARTIAL as usize];
    f.read_exact(&mut buf)?;
    h.update(&buf);
    f.seek(SeekFrom::Start(size - PARTIAL))?;
    f.read_exact(&mut buf)?;
    h.update(&buf);
    p.bytes_done.fetch_add(2 * PARTIAL, Relaxed);
    Ok((*h.finalize().as_bytes(), false))
}

/// Hashes the whole file. `Ok(None)` when cancelled part way.
fn hash_full(path: &str, size: u64, p: &Progress) -> std::io::Result<Option<[u8; 32]>> {
    let mut f = fsys::open_for_hash(path)?;
    if f.metadata()?.len() != size {
        return Err(std::io::Error::other("changed while reading"));
    }
    let mut h = Hasher::new();
    let mut buf = vec![0u8; BUF];
    let mut total = 0u64;
    loop {
        if p.cancel.load(Relaxed) {
            return Ok(None);
        }
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
        total += n as u64;
        p.bytes_done.fetch_add(n as u64, Relaxed);
    }
    if total != size {
        return Err(std::io::Error::other("changed while reading"));
    }
    Ok(Some(*h.finalize().as_bytes()))
}

/// Runs `f` for every task, one pool per physical disk with the disks side by side.
/// Tasks of a disk go in path order, so a spinning disk reads mostly forward.
fn run_per_disk(profiles: &[fsys::DriveProfile], tasks: &[(usize, usize, &str)], cancel: &AtomicBool, f: impl Fn(usize) + Sync) {
    // (physical disk key) -> (threads, task ids)
    let mut disks: HashMap<&str, (usize, Vec<(&str, usize)>)> = HashMap::new();
    for &(id, root, path) in tasks {
        let p = &profiles[root.min(profiles.len() - 1)];
        disks.entry(p.physical.as_str()).or_insert_with(|| (threads_for(p), Vec::new())).1.push((path, id));
    }
    let mut lists: Vec<(usize, Vec<usize>)> = disks
        .into_values()
        .map(|(threads, mut v)| {
            v.sort_unstable();
            (threads, v.into_iter().map(|(_, id)| id).collect())
        })
        .collect();
    lists.sort_by_key(|(_, v)| std::cmp::Reverse(v.len()));
    let cursors: Vec<AtomicUsize> = lists.iter().map(|_| AtomicUsize::new(0)).collect();
    std::thread::scope(|s| {
        for (i, (threads, ids)) in lists.iter().enumerate() {
            for _ in 0..*threads {
                let (cursor, f) = (&cursors[i], &f);
                s.spawn(move || {
                    while !cancel.load(Relaxed) {
                        let k = cursor.fetch_add(1, Relaxed);
                        let Some(&id) = ids.get(k) else { break };
                        f(id);
                    }
                });
            }
        }
    });
}

/// Finds the duplicate sets among the candidates. Reads file contents.
pub fn find(input: &Input, progress: &Progress) -> Found {
    let mut found = Found { roots: input.roots.clone(), min_size: input.min_size, ..Default::default() };
    progress.phase.store(0, Relaxed);

    // 1. Group by size, leaving out cloud-only files.
    let mut by_size: HashMap<u64, Vec<&Candidate>> = HashMap::new();
    for c in &input.candidates {
        if c.cloud {
            found.cloud_skipped += 1;
        } else {
            by_size.entry(c.size).or_default().push(c);
        }
    }

    // 2. Collapse names that are the same file, then keep groups that still have two or more.
    let mut work: Vec<Work> = Vec::new();
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut sizes: Vec<u64> = by_size.keys().copied().collect();
    sizes.sort_unstable_by(|a, b| b.cmp(a));
    for size in sizes {
        let group = &by_size[&size];
        if group.len() < 2 {
            continue;
        }
        let mut units: Vec<(&Candidate, Vec<(&Candidate, AliasKind)>)> = Vec::new();
        let mut index: HashMap<(usize, u128), usize> = HashMap::new();
        for c in group {
            match link_key(c).and_then(|k| index.get(&k).copied()) {
                Some(u) => units[u].1.push((c, AliasKind::Link)),
                None => {
                    if let Some(k) = link_key(c) {
                        index.insert(k, units.len());
                    }
                    units.push((c, Vec::new()));
                }
            }
        }
        if units.len() > 1 {
            // Clones share blocks (macOS): same clone ID on the same volume.
            let mut clones: HashMap<(usize, u64), usize> = HashMap::new();
            let mut kept: Vec<(&Candidate, Vec<(&Candidate, AliasKind)>)> = Vec::new();
            for (c, also) in units {
                match fsys::clone_id(&c.path).map(|id| (c.root, id)) {
                    Some(k) => match clones.get(&k) {
                        Some(&u) => {
                            kept[u].1.push((c, AliasKind::Clone));
                            kept[u].1.extend(also.into_iter());
                        }
                        None => {
                            clones.insert(k, kept.len());
                            kept.push((c, also));
                        }
                    },
                    None => kept.push((c, also)),
                }
            }
            units = kept;
        }
        let loc = |c: &Candidate| Loc { node: c.node, name: c.name.clone(), size: c.size, mtime: c.mtime, root: c.root as u16 };
        let make = |(c, also): &(&Candidate, Vec<(&Candidate, AliasKind)>)| Unit {
            main: loc(c),
            also: also.iter().map(|(a, k)| (loc(a), *k)).collect(),
        };
        if units.len() == 1 {
            if !units[0].1.is_empty() {
                found.linked.push(Linked { size, unit: make(&units[0]) });
            }
            continue;
        }
        for u in &units {
            if !u.1.is_empty() {
                found.linked.push(Linked { size, unit: make(u) });
            }
        }
        let mut g = Vec::with_capacity(units.len());
        for u in &units {
            g.push(work.len());
            work.push(Work { unit: make(u), path: u.0.path.clone(), root: u.0.root, partial: None, full: None, failed: false });
        }
        groups.push(g);
    }

    let bytes_all: u64 = work.iter().map(|w| w.unit.main.size).sum();
    progress.files_total.store(work.len() as u64, Relaxed);
    progress.bytes_total.store(bytes_all, Relaxed);
    progress.files_done.store(0, Relaxed);
    progress.bytes_done.store(0, Relaxed);

    let profiles = profile_of_roots(&input.roots);
    let state = Mutex::new(work);

    // 3. First and last 64 KB of every candidate.
    progress.phase.store(1, Relaxed);
    {
        let tasks: Vec<(usize, usize, String)> = {
            let w = state.lock();
            w.iter().enumerate().map(|(i, w)| (i, w.root, w.path.clone())).collect()
        };
        let task_refs: Vec<(usize, usize, &str)> = tasks.iter().map(|(i, r, p)| (*i, *r, p.as_str())).collect();
        run_per_disk(&profiles, &task_refs, &progress.cancel, |i| {
            let (path, size) = {
                let w = state.lock();
                (w[i].path.clone(), w[i].unit.main.size)
            };
            *progress.current.lock() = path.clone();
            let r = hash_partial(&path, size, progress);
            progress.files_done.fetch_add(1, Relaxed);
            let mut w = state.lock();
            match r {
                Ok((h, whole)) => {
                    w[i].partial = Some(h);
                    if whole {
                        w[i].full = Some(h);
                    }
                }
                Err(_) => w[i].failed = true,
            }
        });
    }

    // 4. Whole files, only where the first and last 64 KB still match.
    let cancelled_early = progress.cancel.load(Relaxed);
    if !cancelled_early {
        progress.phase.store(2, Relaxed);
        let mut survivors: Vec<usize> = Vec::new();
        {
            let w = state.lock();
            for g in &groups {
                let mut by_partial: HashMap<[u8; 32], Vec<usize>> = HashMap::new();
                for &i in g {
                    if let (false, Some(h)) = (w[i].failed, w[i].partial) {
                        by_partial.entry(h).or_default().push(i);
                    }
                }
                for ids in by_partial.into_values().filter(|v| v.len() > 1) {
                    survivors.extend(ids.into_iter().filter(|&i| w[i].full.is_none()));
                }
            }
        }
        let remaining: u64 = {
            let w = state.lock();
            survivors.iter().map(|&i| w[i].unit.main.size).sum()
        };
        // The estimate shrinks to what is still to read.
        progress.bytes_total.store(progress.bytes_done.load(Relaxed) + remaining, Relaxed);
        progress.files_total.store(progress.files_done.load(Relaxed) + survivors.len() as u64, Relaxed);
        let tasks: Vec<(usize, usize, String)> = {
            let w = state.lock();
            survivors.iter().map(|&i| (i, w[i].root, w[i].path.clone())).collect()
        };
        let task_refs: Vec<(usize, usize, &str)> = tasks.iter().map(|(i, r, p)| (*i, *r, p.as_str())).collect();
        run_per_disk(&profiles, &task_refs, &progress.cancel, |i| {
            let (path, size) = {
                let w = state.lock();
                (w[i].path.clone(), w[i].unit.main.size)
            };
            *progress.current.lock() = path.clone();
            let r = hash_full(&path, size, progress);
            let mut w = state.lock();
            match r {
                Ok(Some(h)) => {
                    w[i].full = Some(h);
                    progress.files_done.fetch_add(1, Relaxed);
                }
                Ok(None) => {}
                Err(_) => {
                    w[i].failed = true;
                    progress.files_done.fetch_add(1, Relaxed);
                }
            }
        });
    }

    // 5. Equal full hashes of equal-size files are a duplicate set.
    progress.phase.store(3, Relaxed);
    found.partial = progress.cancel.load(Relaxed);
    let work = state.into_inner();
    found.unreadable = work.iter().filter(|w| w.failed).count() as u64;
    found.bytes_read = progress.bytes_done.load(Relaxed);
    let mut sets: Vec<Set> = Vec::new();
    for g in &groups {
        let mut by_hash: HashMap<[u8; 32], Vec<usize>> = HashMap::new();
        for &i in g {
            if let (false, Some(h)) = (work[i].failed, work[i].full) {
                by_hash.entry(h).or_default().push(i);
            }
        }
        for (hash, ids) in by_hash {
            if ids.len() < 2 {
                continue;
            }
            let first = &work[ids[0]].unit.main;
            sets.push(Set {
                id: 0,
                size: first.size,
                cat: category(&ext_of(&first.name)) as u8,
                hash,
                units: ids.iter().map(|&i| work[i].unit.clone()).collect(),
            });
        }
    }
    sets.sort_by(|a, b| b.reclaimable().cmp(&a.reclaimable()).then(a.hash.cmp(&b.hash)));
    for (i, s) in sets.iter_mut().enumerate() {
        s.id = i as u32;
    }
    progress.sets.store(sets.len() as u64, Relaxed);
    found.sets = sets;
    found
}

// ---------------------------------------------------------------------------
// Duplicate folders

impl Found {
    /// Whole folders whose every file sits in a duplicate set and whose contents match
    /// another folder's: same file names, same hashes, same subfolders, all the way down.
    /// Only the outermost match is listed: if `Backup\Photos` equals `Photos`, their
    /// subfolders are not listed again.
    pub fn compute_folders(&mut self, scan: &Scan) {
        let mut hash_of: HashMap<(u32, &str), [u8; 32]> = HashMap::new();
        for s in &self.sets {
            for u in &s.units {
                hash_of.insert((u.main.node, &u.main.name), s.hash);
                for (a, _) in &u.also {
                    hash_of.insert((a.node, &a.name), s.hash);
                }
            }
        }
        let mut files_of: HashMap<u32, Vec<(&str, Option<[u8; 32]>, bool)>> = HashMap::new();
        for f in &scan.files {
            files_of.entry(f.node).or_default().push((&f.name, hash_of.get(&(f.node, &*f.name)).copied(), f.cloud));
        }
        let n = scan.nodes.len();
        let mut folder_hash: Vec<Option<[u8; 32]>> = vec![None; n];
        // Children always come after their parent, so walking backwards is bottom-up.
        for i in (0..n).rev() {
            let node = &scan.nodes[i];
            if node.removed || node.denied || (i == 0 && scan.roots.len() > 1) {
                continue;
            }
            let files = files_of.get(&(i as u32)).map(Vec::as_slice).unwrap_or(&[]);
            // Every file in the folder must be indexed (big enough), real, and in a set.
            if node.own_files as usize != files.len() || files.iter().any(|(_, h, cloud)| *cloud || h.is_none()) {
                continue;
            }
            let mut entries: Vec<(u8, &str, [u8; 32])> = files.iter().map(|(name, h, _)| (b'f', *name, h.unwrap())).collect();
            let mut ok = true;
            for &c in &node.children {
                let kid = &scan.nodes[c as usize];
                if kid.removed {
                    continue;
                }
                match folder_hash[c as usize] {
                    Some(h) => entries.push((b'd', kid.name.as_str(), h)),
                    None => {
                        ok = false;
                        break;
                    }
                }
            }
            if !ok || node.files == 0 {
                continue;
            }
            entries.sort_unstable();
            let mut h = Hasher::new();
            for (kind, name, hash) in entries {
                h.update(&[kind]);
                h.update(&(name.len() as u64).to_le_bytes());
                h.update(name.as_bytes());
                h.update(&hash);
            }
            folder_hash[i] = Some(*h.finalize().as_bytes());
        }
        let mut groups: HashMap<[u8; 32], Vec<u32>> = HashMap::new();
        for (i, h) in folder_hash.iter().enumerate() {
            if let Some(h) = h {
                groups.entry(*h).or_default().push(i as u32);
            }
        }
        groups.retain(|_, v| v.len() > 1);
        let grouped: HashSet<u32> = groups.values().flatten().copied().collect();
        let mut out: Vec<FolderGroup> = Vec::new();
        for (_, mut nodes) in groups {
            nodes.retain(|&i| {
                let p = scan.nodes[i as usize].parent;
                p == u32::MAX || !grouped.contains(&p)
            });
            if nodes.len() > 1 {
                nodes.sort_unstable();
                let first = &scan.nodes[nodes[0] as usize];
                out.push(FolderGroup { id: 0, size: first.size, files: first.files, nodes });
            }
        }
        out.sort_by(|a, b| {
            let (ra, rb) = (a.size * (a.nodes.len() as u64 - 1), b.size * (b.nodes.len() as u64 - 1));
            rb.cmp(&ra).then(a.nodes.cmp(&b.nodes))
        });
        for (i, f) in out.iter_mut().enumerate() {
            f.id = i as u32;
        }
        self.folders = out;
    }
}

// ---------------------------------------------------------------------------
// Totals and views of the result

#[derive(Serialize, Clone, Debug, Default)]
pub struct Totals {
    /// Files in a duplicate set (one per physical copy).
    pub files: u64,
    pub sets: u64,
    /// Bytes those files take together.
    pub bytes: u64,
    /// Space you could free: (copies - 1) x size, summed over every set.
    pub reclaimable: u64,
    /// Files with more than one name or clone sharing one copy on disk.
    pub linked: u64,
    pub linked_bytes: u64,
    pub folders: u64,
    pub folder_reclaimable: u64,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct CatRow {
    pub cat: usize,
    pub files: u64,
    pub reclaimable: u64,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct DriveRow {
    pub root: String,
    /// Duplicate files on this drive that are extra copies, kept by nothing else on it.
    pub files: u64,
    /// Space freed if everything on this drive that has a twin elsewhere were removed.
    pub extra: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Overview {
    pub partial: bool,
    pub min_size: u64,
    pub totals: Totals,
    pub by_cat: Vec<CatRow>,
    pub drives: Vec<DriveRow>,
    /// `matrix[i][j]` (i != j): bytes of one copy of every set held on both drive i and
    /// drive j. `matrix[i][i]`: space freed by removing extra copies within drive i.
    pub matrix: Vec<Vec<u64>>,
    pub unreadable: u64,
    pub cloud_skipped: u64,
    pub bytes_read: u64,
    pub roots: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct LocRow {
    pub node: u32,
    pub name: String,
    pub folder: String,
    pub path: String,
    pub root: u16,
    pub size: u64,
    pub mtime: i64,
    /// Other names or clones that share this copy.
    pub also: usize,
    pub also_kind: Option<AliasKind>,
}

#[derive(Serialize, Clone, Debug)]
pub struct SetRow {
    pub id: u32,
    pub name: String,
    pub size: u64,
    pub copies: usize,
    pub reclaimable: u64,
    pub cat: u8,
    pub drives: Vec<u16>,
    pub locs: Vec<LocRow>,
}

#[derive(Serialize, Clone, Debug)]
pub struct SetsResult {
    pub rows: Vec<SetRow>,
    pub matched: usize,
    pub matched_reclaimable: u64,
}

#[derive(Deserialize, Clone, Debug, Default)]
pub struct SetQuery {
    pub search: Option<String>,
    pub cat: Option<u8>,
    pub drive: Option<u16>,
    pub min_size: Option<u64>,
    pub limit: Option<usize>,
}

#[derive(Serialize, Clone, Debug)]
pub struct FolderRow {
    pub id: u32,
    pub name: String,
    pub size: u64,
    pub files: u64,
    pub reclaimable: u64,
    pub copies: Vec<FolderCopy>,
}

#[derive(Serialize, Clone, Debug)]
pub struct FolderCopy {
    pub node: u32,
    pub path: String,
    pub root: u16,
}

#[derive(Serialize, Clone, Debug)]
pub struct LinkedRow {
    pub name: String,
    pub size: u64,
    pub locs: Vec<LocRow>,
}

fn split_path(path: &str) -> (String, String) {
    match path.rfind(SEP) {
        Some(i) => (path[..i].to_string(), path[i + 1..].to_string()),
        None => (String::new(), path.to_string()),
    }
}

impl Found {
    pub fn totals(&self) -> Totals {
        let mut t = Totals::default();
        for s in &self.sets {
            t.sets += 1;
            t.files += s.units.len() as u64;
            t.bytes += s.size * s.units.len() as u64;
            t.reclaimable += s.reclaimable();
        }
        t.linked = self.linked.len() as u64;
        t.linked_bytes = self.linked.iter().map(|l| l.size).sum();
        t.folders = self.folders.len() as u64;
        t.folder_reclaimable = self.folders.iter().map(|f| f.size * (f.nodes.len() as u64 - 1)).sum();
        t
    }

    pub fn overview(&self) -> Overview {
        let k = self.roots.len().max(1);
        let mut by_cat = vec![CatRow::default(); CATS];
        for (i, c) in by_cat.iter_mut().enumerate() {
            c.cat = i;
        }
        let mut drives: Vec<DriveRow> = (0..k).map(|i| DriveRow { root: self.roots.get(i).cloned().unwrap_or_default(), files: 0, extra: 0 }).collect();
        let mut matrix = vec![vec![0u64; k]; k];
        for s in &self.sets {
            let c = &mut by_cat[(s.cat as usize).min(CATS - 1)];
            c.files += s.units.len() as u64;
            c.reclaimable += s.reclaimable();
            let mut count = vec![0u64; k];
            for u in &s.units {
                count[(u.main.root as usize).min(k - 1)] += 1;
            }
            for i in 0..k {
                if count[i] == 0 {
                    continue;
                }
                if count[i] > 1 {
                    matrix[i][i] += (count[i] - 1) * s.size;
                }
                for j in (i + 1)..k {
                    if count[j] > 0 {
                        matrix[i][j] += s.size;
                        matrix[j][i] += s.size;
                    }
                }
            }
            // The extra copies are charged to the drives that hold more than the first one.
            let mut first = true;
            for i in 0..k {
                if count[i] == 0 {
                    continue;
                }
                let extra = if first { count[i] - 1 } else { count[i] };
                first = false;
                drives[i].files += extra;
                drives[i].extra += extra * s.size;
            }
        }
        Overview {
            partial: self.partial,
            min_size: self.min_size,
            totals: self.totals(),
            by_cat,
            drives,
            matrix,
            unreadable: self.unreadable,
            cloud_skipped: self.cloud_skipped,
            bytes_read: self.bytes_read,
            roots: self.roots.clone(),
        }
    }

    fn loc_row(&self, scan: &Scan, l: &Loc, also: &[(Loc, AliasKind)]) -> LocRow {
        let mut folder = scan.path_of(l.node);
        let path = {
            let mut p = folder.clone();
            if !p.ends_with(SEP) {
                p.push(SEP);
            }
            p.push_str(&l.name);
            p
        };
        if folder.is_empty() {
            folder = split_path(&path).0;
        }
        LocRow {
            node: l.node,
            name: l.name.to_string(),
            folder,
            path,
            root: l.root,
            size: l.size,
            mtime: l.mtime,
            also: also.len(),
            also_kind: also.first().map(|(_, k)| *k),
        }
    }

    pub fn query_sets(&self, scan: &Scan, q: &SetQuery) -> SetsResult {
        let search = q.search.as_deref().map(str::to_lowercase).filter(|s| !s.is_empty());
        let min = q.min_size.unwrap_or(0);
        let mut matched = 0usize;
        let mut matched_reclaimable = 0u64;
        let mut rows = Vec::new();
        let limit = q.limit.unwrap_or(200);
        for s in &self.sets {
            if s.size < min || q.cat.is_some_and(|c| c != s.cat) {
                continue;
            }
            if q.drive.is_some_and(|d| !s.units.iter().any(|u| u.main.root == d)) {
                continue;
            }
            if let Some(needle) = &search {
                let hit = s.units.iter().any(|u| u.main.name.to_lowercase().contains(needle.as_str()));
                if !hit {
                    continue;
                }
            }
            matched += 1;
            matched_reclaimable += s.reclaimable();
            if rows.len() < limit {
                let mut drives: Vec<u16> = s.units.iter().map(|u| u.main.root).collect();
                drives.sort_unstable();
                drives.dedup();
                rows.push(SetRow {
                    id: s.id,
                    name: s.units[0].main.name.to_string(),
                    size: s.size,
                    copies: s.units.len(),
                    reclaimable: s.reclaimable(),
                    cat: s.cat,
                    drives,
                    locs: s.units.iter().map(|u| self.loc_row(scan, &u.main, &u.also)).collect(),
                });
            }
        }
        SetsResult { rows, matched, matched_reclaimable }
    }

    pub fn folder_rows(&self, scan: &Scan, limit: usize) -> Vec<FolderRow> {
        let roots = root_of_nodes(scan);
        self.folders
            .iter()
            .take(limit)
            .map(|f| FolderRow {
                id: f.id,
                name: scan.nodes[f.nodes[0] as usize].name.clone(),
                size: f.size,
                files: f.files,
                reclaimable: f.size * (f.nodes.len() as u64 - 1),
                copies: f
                    .nodes
                    .iter()
                    .map(|&n| FolderCopy { node: n, path: scan.path_of(n), root: roots.get(n as usize).copied().unwrap_or(0) as u16 })
                    .collect(),
            })
            .collect()
    }

    pub fn linked_rows(&self, scan: &Scan, limit: usize) -> Vec<LinkedRow> {
        let mut v: Vec<&Linked> = self.linked.iter().collect();
        v.sort_by(|a, b| b.size.cmp(&a.size));
        v.into_iter()
            .take(limit)
            .map(|l| {
                let mut locs = vec![self.loc_row(scan, &l.unit.main, &l.unit.also)];
                locs.extend(l.unit.also.iter().map(|(a, _)| self.loc_row(scan, a, &[])));
                LinkedRow { name: l.unit.main.name.to_string(), size: l.size, locs }
            })
            .collect()
    }
}

// ---------------------------------------------------------------------------
// Keep one, move the rest

/// Which copy of each set to keep.
#[derive(Deserialize, Clone, Debug)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Rule {
    Newest,
    Oldest,
    /// The copy with the shortest path.
    Shortest,
    /// A copy on this drive (the newest, if it holds several).
    Drive { root: u16 },
    /// The copy chosen by hand: set id -> index of the copy.
    Manual { keep: HashMap<u32, usize> },
}

/// For one set: the copy to keep and the copies to move to the Recycle Bin / Trash.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct PlanItem {
    pub set: u32,
    pub keep: usize,
    pub moves: Vec<usize>,
}

#[derive(Serialize, Clone, Debug)]
pub struct PlanRow {
    pub item: PlanItem,
    pub name: String,
    pub size: u64,
    pub keep: LocRow,
    pub moves: Vec<LocRow>,
}

#[derive(Serialize, Clone, Debug)]
pub struct PlanView {
    pub rows: Vec<PlanRow>,
    pub files: u64,
    /// Space freed when every listed copy has moved.
    pub bytes: u64,
    /// Sets the rule could not decide (for example no copy on the chosen drive).
    pub undecided: u64,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct ApplyReport {
    pub moved_files: u64,
    pub moved_bytes: u64,
    /// Copies left alone, with the reason.
    pub skipped: Vec<Skipped>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Skipped {
    pub path: String,
    pub reason: String,
}

impl Found {
    fn set(&self, id: u32) -> Option<&Set> {
        self.sets.get(id as usize).filter(|s| s.id == id)
    }

    fn path_of(&self, scan: &Scan, l: &Loc) -> String {
        let mut p = scan.path_of(l.node);
        if !p.ends_with(SEP) {
            p.push(SEP);
        }
        p.push_str(&l.name);
        p
    }

    /// Picks the copy to keep in each of `sets` by `rule`. Never plans to move every copy.
    pub fn plan(&self, scan: &Scan, sets: &[u32], rule: &Rule) -> PlanView {
        let mut view = PlanView { rows: Vec::new(), files: 0, bytes: 0, undecided: 0 };
        for &id in sets {
            let Some(s) = self.set(id) else { continue };
            let pick = match rule {
                Rule::Newest => (0..s.units.len()).max_by_key(|&i| (s.units[i].main.mtime, std::cmp::Reverse(i))),
                Rule::Oldest => (0..s.units.len()).min_by_key(|&i| (s.units[i].main.mtime, i)),
                Rule::Shortest => (0..s.units.len()).min_by_key(|&i| (self.path_of(scan, &s.units[i].main).chars().count(), i)),
                Rule::Drive { root } => (0..s.units.len())
                    .filter(|&i| s.units[i].main.root == *root)
                    .max_by_key(|&i| (s.units[i].main.mtime, std::cmp::Reverse(i))),
                Rule::Manual { keep } => keep.get(&id).copied().filter(|&i| i < s.units.len()),
            };
            let Some(keep) = pick else {
                view.undecided += 1;
                continue;
            };
            let moves: Vec<usize> = (0..s.units.len()).filter(|&i| i != keep).collect();
            if moves.is_empty() {
                continue;
            }
            view.files += moves.iter().map(|&i| 1 + s.units[i].also.len() as u64).sum::<u64>();
            view.bytes += s.size * moves.len() as u64;
            view.rows.push(PlanRow {
                name: s.units[keep].main.name.to_string(),
                size: s.size,
                keep: self.loc_row(scan, &s.units[keep].main, &s.units[keep].also),
                moves: moves.iter().map(|&i| self.loc_row(scan, &s.units[i].main, &s.units[i].also)).collect(),
                item: PlanItem { set: id, keep, moves },
            });
        }
        view
    }

    /// Checks a plan against the result and the files on disk, returning what is safe to
    /// move: for each set the indices of copies to move, with every path to trash.
    /// A set is skipped when its kept copy changed or went missing; a copy is skipped when
    /// its size or last-modified time no longer matches what was scanned.
    pub fn vet(&self, scan: &Scan, items: &[PlanItem], report: &mut ApplyReport) -> Vec<(u32, Vec<(usize, Vec<String>)>)> {
        let mut out = Vec::new();
        for item in items {
            let Some(s) = self.set(item.set) else { continue };
            let mut moves: Vec<usize> = item.moves.clone();
            moves.sort_unstable();
            moves.dedup();
            // Never the last copy: the kept one is outside the moves and must still exist.
            if item.keep >= s.units.len() || moves.contains(&item.keep) || moves.iter().any(|&i| i >= s.units.len()) || moves.is_empty() {
                continue;
            }
            let keep = &s.units[item.keep].main;
            let keep_path = self.path_of(scan, keep);
            if fsys::file_stamp(&keep_path) != Some((keep.size, keep.mtime, false)) {
                report.skipped.push(Skipped { path: keep_path, reason: "The copy to keep changed or is gone, so nothing in this set was moved".into() });
                continue;
            }
            let mut ok = Vec::new();
            for &i in &moves {
                let u = &s.units[i];
                let paths: Vec<(String, &Loc)> =
                    std::iter::once((self.path_of(scan, &u.main), &u.main)).chain(u.also.iter().map(|(a, _)| (self.path_of(scan, a), a))).collect();
                let bad = paths.iter().find(|(p, l)| fsys::file_stamp(p) != Some((l.size, l.mtime, false)));
                match bad {
                    Some((p, _)) => report.skipped.push(Skipped { path: p.clone(), reason: "Changed or moved since the scan".into() }),
                    None => ok.push((i, paths.into_iter().map(|(p, _)| p).collect())),
                }
            }
            if !ok.is_empty() {
                out.push((item.set, ok));
            }
        }
        out
    }

    /// Takes copies out of the result after they moved to the trash, and out of the scan's
    /// folder totals. `gone` lists (set id, unit index) pairs. Returns every (folder, name)
    /// that left the scan, so other per-file data kept for the session can follow.
    pub fn apply_moved(&mut self, scan: &mut Scan, gone: &[(u32, usize)]) -> Vec<(u32, Box<str>)> {
        let mut removed: Vec<(u32, Box<str>)> = Vec::new();
        let mut by_set: HashMap<u32, Vec<usize>> = HashMap::new();
        for &(s, u) in gone {
            by_set.entry(s).or_default().push(u);
        }
        for (id, idxs) in by_set {
            let Some(s) = self.sets.get_mut(id as usize).filter(|s| s.id == id) else { continue };
            let idxs: HashSet<usize> = idxs.into_iter().collect();
            for &i in &idxs {
                let u = &s.units[i];
                // Windows lists every link of a file in the scan's totals; macOS and Linux
                // counted the file once, so its other links must not come off again.
                let names: Vec<&Loc> = std::iter::once(&u.main).chain(u.also.iter().map(|(a, _)| a)).collect();
                for (k, l) in names.into_iter().enumerate() {
                    removed.push((l.node, l.name.clone()));
                    let counted_once = cfg!(unix) && k > 0 && u.also.get(k - 1).is_some_and(|(_, kind)| *kind == AliasKind::Link);
                    if counted_once {
                        scan.forget_file(l.node, &l.name);
                    } else {
                        scan.remove_file(l.node, &l.name);
                    }
                }
            }
            let mut i = 0;
            s.units.retain(|_| {
                let keep = !idxs.contains(&i);
                i += 1;
                keep
            });
        }
        self.sets.retain(|s| s.units.len() > 1);
        self.sets.sort_by(|a, b| b.reclaimable().cmp(&a.reclaimable()).then(a.hash.cmp(&b.hash)));
        for (i, s) in self.sets.iter_mut().enumerate() {
            s.id = i as u32;
        }
        self.compute_folders(scan);
        removed
    }

    /// Drops everything inside a folder that was moved to the trash.
    pub fn forget_folder(&mut self, scan: &Scan) {
        let live = |l: &Loc| scan.nodes.get(l.node as usize).is_some_and(|n| !n.removed);
        for s in &mut self.sets {
            s.units.retain(|u| live(&u.main));
            for u in &mut s.units {
                u.also.retain(|(a, _)| live(a));
            }
        }
        self.linked.retain(|l| live(&l.unit.main));
        self.sets.retain(|s| s.units.len() > 1);
        for (i, s) in self.sets.iter_mut().enumerate() {
            s.id = i as u32;
        }
        self.compute_folders(scan);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::testkit::TempTree;

    fn run_find(t: &TempTree, min: u64) -> (Scan, Found) {
        let scan = t.scan(1);
        let input = Input::from_scan(&scan, min);
        let found = find(&input, &Progress::new());
        (scan, found)
    }

    fn names(found: &Found, scan: &Scan, s: &Set) -> Vec<String> {
        let mut v: Vec<String> = s.units.iter().map(|u| found.path_of(scan, &u.main)[scan.root.len() + 1..].to_string()).collect();
        v.sort();
        v
    }

    fn norm(v: Vec<String>) -> Vec<String> {
        v.into_iter().map(|s| s.replace('\\', "/")).collect()
    }

    #[test]
    fn finds_exact_copies_and_ignores_look_alikes() {
        let t = TempTree::new("dupes-basic");
        let a = vec![5u8; 300_000];
        let mut b = a.clone();
        let last = b.len() - 1;
        b[last] = 9; // same size and same first 64 KB, differs only at the very end
        let mut c = a.clone();
        c[150_000] = 1; // differs in the middle: only the full hash can tell
        t.file("one/photo.bin", &a);
        t.file("two/photo copy.bin", &a);
        t.file("three/photo.bin", &a);
        t.file("one/other.bin", &b);
        t.file("two/middle.bin", &c);
        t.file("one/tiny.bin", b"hello");
        t.file("two/tiny.bin", b"hello");
        t.file("one/empty.bin", b"");
        t.file("two/empty.bin", b"");
        let (scan, found) = run_find(&t, 1);
        assert!(!found.partial);
        // The empty files are not indexed; the two "hello" files are a set; so are three photos.
        assert_eq!(found.sets.len(), 2, "{:?}", found.sets.iter().map(|s| (s.size, s.units.len())).collect::<Vec<_>>());
        let photos = found.sets.iter().find(|s| s.size == 300_000).unwrap();
        assert_eq!(photos.units.len(), 3);
        assert_eq!(photos.reclaimable(), 600_000);
        assert_eq!(norm(names(&found, &scan, photos)), ["one/photo.bin", "three/photo.bin", "two/photo copy.bin"]);
        let tiny = found.sets.iter().find(|s| s.size == 5).unwrap();
        assert_eq!(tiny.units.len(), 2);
        // Sorted by what you could free.
        assert_eq!(found.sets[0].size, 300_000);
        let totals = found.totals();
        assert_eq!((totals.sets, totals.files, totals.reclaimable), (2, 5, 600_005));
    }

    #[test]
    fn the_minimum_size_leaves_small_files_out() {
        let t = TempTree::new("dupes-min");
        t.file("a/big.bin", &vec![1u8; 4000]);
        t.file("b/big.bin", &vec![1u8; 4000]);
        t.file("a/small.bin", &vec![2u8; 100]);
        t.file("b/small.bin", &vec![2u8; 100]);
        let (_, found) = run_find(&t, 1000);
        assert_eq!(found.sets.len(), 1);
        assert_eq!(found.sets[0].size, 4000);
    }

    #[test]
    fn hard_links_are_one_copy_and_use_no_extra_space() {
        let t = TempTree::new("dupes-links");
        let body = vec![3u8; 200_000];
        let p = t.file("a/data.bin", &body);
        std::fs::hard_link(&p, t.0.join("a/data-link.bin")).unwrap();
        let (_, found) = run_find(&t, 1);
        assert!(found.sets.is_empty(), "two names for one file are not a duplicate");
        assert_eq!(found.linked.len(), 1);
        assert_eq!(found.linked[0].unit.also.len(), 1);
        // With a real second copy: the linked pair counts as one copy.
        t.file("b/data.bin", &body);
        let (_, found) = run_find(&t, 1);
        assert_eq!(found.sets.len(), 1);
        assert_eq!(found.sets[0].units.len(), 2, "linked names collapse into one copy");
        assert_eq!(found.sets[0].reclaimable(), 200_000);
        let linked_unit = found.sets[0].units.iter().find(|u| !u.also.is_empty()).expect("one copy lists its other name");
        assert_eq!(linked_unit.also[0].1, AliasKind::Link);
    }

    #[test]
    fn cancelling_keeps_no_unconfirmed_sets_and_says_partial() {
        let t = TempTree::new("dupes-cancel");
        t.file("a/x.bin", &vec![7u8; 500_000]);
        t.file("b/x.bin", &vec![7u8; 500_000]);
        let scan = t.scan(1);
        let input = Input::from_scan(&scan, 1);
        let p = Progress::new();
        p.cancel.store(true, Relaxed);
        let found = find(&input, &p);
        assert!(found.partial);
        assert!(found.sets.is_empty());
    }

    #[test]
    fn duplicate_folders_match_by_names_and_contents() {
        let t = TempTree::new("dupes-folders");
        for root in ["E/Photos/2021", "G/Backup/Photos/2021"] {
            t.file(&format!("{root}/a.jpg"), &vec![1u8; 2000]);
            t.file(&format!("{root}/sub/b.jpg"), &vec![2u8; 3000]);
        }
        // Same files, different name: not the same folder.
        t.file("E/Other/a.jpg", &vec![1u8; 2000]);
        let (scan, mut found) = run_find(&t, 1);
        found.compute_folders(&scan);
        assert_eq!(found.folders.len(), 1);
        let g = &found.folders[0];
        assert_eq!(g.nodes.len(), 2);
        let paths: Vec<String> = g.nodes.iter().map(|&n| scan.path_of(n).replace('\\', "/")).collect();
        assert!(paths.iter().any(|p| p.ends_with("E/Photos")), "{paths:?}");
        assert!(paths.iter().any(|p| p.ends_with("G/Backup/Photos")), "{paths:?}");
        assert_eq!(g.size, 5000);
        // The outermost match wins: 2021 and sub are not listed again.
        assert!(!paths.iter().any(|p| p.ends_with("/2021") || p.ends_with("/sub")));
    }

    #[test]
    fn keep_one_never_plans_to_move_the_last_copy() {
        let t = TempTree::new("dupes-plan");
        t.file("a/x.bin", &vec![7u8; 5000]);
        t.file("b/x.bin", &vec![7u8; 5000]);
        t.file("c/x.bin", &vec![7u8; 5000]);
        let (scan, found) = run_find(&t, 1);
        let ids = [found.sets[0].id];
        for rule in [Rule::Newest, Rule::Oldest, Rule::Shortest] {
            let plan = found.plan(&scan, &ids, &rule);
            assert_eq!(plan.rows.len(), 1);
            let item = &plan.rows[0].item;
            assert_eq!(item.moves.len(), 2);
            assert!(!item.moves.contains(&item.keep));
        }
        // A plan that tries to move everything is refused by the check.
        let mut report = ApplyReport::default();
        let bad = PlanItem { set: ids[0], keep: 0, moves: vec![0, 1, 2] };
        assert!(found.vet(&scan, &[bad], &mut report).is_empty());
        // A plan with a valid keep passes, and stale files are skipped, not moved.
        let good = PlanItem { set: ids[0], keep: 0, moves: vec![1, 2] };
        let vetted = found.vet(&scan, std::slice::from_ref(&good), &mut report);
        assert_eq!(vetted.len(), 1);
        assert_eq!(vetted[0].1.len(), 2);
        std::fs::write(found.path_of(&scan, &found.sets[0].units[1].main), vec![7u8; 5001]).unwrap();
        let vetted = found.vet(&scan, &[good], &mut report);
        assert_eq!(vetted[0].1.len(), 1, "the changed copy is skipped");
        assert_eq!(report.skipped.len(), 1);
    }

    #[test]
    fn after_moving_copies_the_scan_and_the_sets_shrink_without_a_rescan() {
        let t = TempTree::new("dupes-apply");
        t.file("a/x.bin", &vec![7u8; 5000]);
        t.file("b/x.bin", &vec![7u8; 5000]);
        t.file("c/x.bin", &vec![7u8; 5000]);
        let (mut scan, mut found) = run_find(&t, 1);
        let before = scan.nodes[0].size;
        found.apply_moved(&mut scan, &[(0, 1)]);
        assert_eq!(scan.nodes[0].size, before - 5000);
        assert_eq!(found.sets.len(), 1);
        assert_eq!(found.sets[0].units.len(), 2);
        found.apply_moved(&mut scan, &[(0, 1)]);
        assert!(found.sets.is_empty(), "one copy left is not a duplicate");
    }

    /// Reading to compare must not touch a file's last-access time (Linux, where the files are ours).
    #[cfg(target_os = "linux")]
    #[test]
    fn comparing_files_leaves_access_times_alone() {
        use std::os::unix::fs::MetadataExt;
        let t = TempTree::new("dupes-atime");
        let p1 = t.file("a/x.bin", &vec![7u8; 300_000]);
        let p2 = t.file("b/x.bin", &vec![7u8; 300_000]);
        let at = |p: &std::path::Path| {
            let m = std::fs::metadata(p).unwrap();
            (m.atime(), m.atime_nsec())
        };
        let before = (at(&p1), at(&p2));
        let (_, found) = run_find(&t, 1);
        assert_eq!(found.sets.len(), 1, "the files were really read");
        assert_eq!((at(&p1), at(&p2)), before);
    }

    #[test]
    fn the_estimate_counts_only_files_that_share_a_size() {
        let t = TempTree::new("dupes-estimate");
        t.file("a/x.bin", &vec![1u8; 5000]);
        t.file("b/x.bin", &vec![2u8; 5000]);
        t.file("a/alone.bin", &vec![3u8; 7000]);
        let scan = t.scan(1);
        let est = estimate(&Input::from_scan(&scan, 1));
        assert_eq!((est.files, est.bytes), (2, 10_000));
    }

    #[test]
    fn overview_matrix_shows_which_drives_share_files() {
        // Two "drives" are two scanned folders.
        let t = TempTree::new("dupes-matrix");
        t.file("d1/x.bin", &vec![1u8; 4000]);
        t.file("d2/x.bin", &vec![1u8; 4000]);
        t.file("d1/y.bin", &vec![2u8; 1000]);
        t.file("d1/sub/y.bin", &vec![2u8; 1000]);
        let roots = vec![t.0.join("d1").to_string_lossy().into_owned(), t.0.join("d2").to_string_lossy().into_owned()];
        let scan = crate::scan::run_with(&roots, &[], &crate::scan::Progress::new(), crate::scan::Options { index_min: 1 }, crate::scan::now_unix());
        let found = find(&Input::from_scan(&scan, 1), &Progress::new());
        let ov = found.overview();
        let (i, j) = (scan.roots.iter().position(|r| r.ends_with("d1")).unwrap(), scan.roots.iter().position(|r| r.ends_with("d2")).unwrap());
        assert_eq!(ov.matrix[i][j], 4000);
        assert_eq!(ov.matrix[j][i], 4000);
        assert_eq!(ov.matrix[i][i], 1000, "a copy of y.bin inside d1 itself");
        assert_eq!(ov.totals.reclaimable, 5000);
    }
}
