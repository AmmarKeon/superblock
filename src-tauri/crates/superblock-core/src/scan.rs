//! Parallel folder scanner. Walks a tree with rayon, then flattens it into a
//! `Vec<Node>` where every folder knows its recursive size, how that size is
//! split across file categories and file ages, and its children.

use crate::fsys::{self, EntryKind, SEP};
use crate::opened::{self, Tally, UsedSource};
use parking_lot::Mutex;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::time::{SystemTime, UNIX_EPOCH};

pub const CATS: usize = 9;
pub const AGES: usize = 6;
/// Months of history kept for the "when was this data written" timeline.
pub const MONTHS: usize = 240;

/// Category index for a lowercase extension. Order matches the UI legend.
pub fn category(ext: &str) -> usize {
    match ext {
        "mp4" | "mkv" | "avi" | "mov" | "wmv" | "webm" | "m4v" | "flv" | "ts" | "m2ts" | "mts" | "mpg" | "mpeg" | "vob" | "3gp" | "prproj" | "braw" | "r3d" => 0,
        "exe" | "dll" | "sys" | "msi" | "pak" | "ucas" | "utoc" | "vpk" | "bundle" | "assets" | "resource" | "resources" | "bin" | "dat" | "so" | "node" | "appx" | "msix" | "cab" | "mui" | "ocx" | "pck" | "forge" | "wad" | "big" | "rpf" | "upk" | "uasset" | "umap" | "gguf" | "safetensors" | "ckpt" | "pt" | "pth" | "onnx" => 1,
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "tif" | "tiff" | "webp" | "heic" | "heif" | "raw" | "cr2" | "cr3" | "nef" | "arw" | "dng" | "psd" | "psb" | "svg" | "ico" | "avif" | "exr" | "hdr" | "kra" | "xcf" | "blend" | "fbx" | "obj" | "dds" | "tga" => 2,
        "zip" | "rar" | "7z" | "tar" | "gz" | "tgz" | "bz2" | "xz" | "zst" | "iso" | "img" | "vhd" | "vhdx" | "vmdk" | "vdi" | "qcow2" | "wim" | "esd" | "dmg" | "lz4" | "nupkg" | "crate" | "whl" => 3,
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "opus" | "m4a" | "wma" | "aiff" | "aif" | "mid" | "midi" | "als" | "flp" | "wem" | "bnk" | "fsb" => 4,
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp" | "txt" | "rtf" | "md" | "epub" | "mobi" | "csv" | "pages" | "numbers" | "key" | "one" | "pst" | "ost" | "eml" | "msg" | "tex" => 5,
        "rs" | "js" | "mjs" | "cjs" | "jsx" | "tsx" | "py" | "pyc" | "pyd" | "java" | "class" | "jar" | "c" | "h" | "cpp" | "hpp" | "cc" | "cs" | "go" | "rb" | "php" | "html" | "css" | "scss" | "json" | "yaml" | "yml" | "toml" | "xml" | "sql" | "sqlite" | "db" | "lib" | "a" | "o" | "pdb" | "rlib" | "rmeta" | "wasm" | "map" | "lock" | "kt" | "swift" | "dart" | "lua" | "sh" | "ps1" | "bat" | "ipynb" | "idx" | "pack" => 6,
        "tmp" | "temp" | "log" | "etl" | "dmp" | "mdmp" | "bak" | "old" | "cache" | "crdownload" | "part" | "partial" | "download" | "evtx" | "blf" | "regtrans-ms" | "thumbcache" | "chk" | "swp" | "edb" | "jfm" => 7,
        _ => 8,
    }
}

/// Age bucket from the number of days since the last write (or open).
pub(crate) fn age_bucket(days: i64) -> usize {
    match days {
        d if d < 7 => 0,
        d if d < 30 => 1,
        d if d < 182 => 2,
        d if d < 365 => 3,
        d if d < 365 * 3 => 4,
        _ => 5,
    }
}

/// Days since 1970-01-01 → (year, month 1..=12). Howard Hinnant's algorithm.
fn civil(days: i64) -> (i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m)
}

pub fn now_unix() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

#[derive(Default, Clone, Serialize, Deserialize)]
pub struct Node {
    pub name: String,
    pub parent: u32,
    pub depth: u16,
    pub size: u64,
    pub own_size: u64,
    pub files: u64,
    pub own_files: u32,
    pub dirs: u64,
    pub newest: i64,
    pub denied: bool,
    pub age: [u64; AGES],
    pub cat: [u64; CATS],
    /// Bytes by last-opened bucket, like `age`; see `opened.rs`.
    pub used_age: [u64; AGES],
    /// Newest last-opened time of any file inside.
    pub newest_used: i64,
    /// Child folder indices, largest first.
    pub children: Vec<u32>,
    /// Number of nodes in this subtree as laid out in `Scan::nodes` (itself included).
    /// Fixed at scan time, so subtree ranges stay valid after a folder is removed.
    pub span: u32,
    /// Moved to the trash after the scan; hidden from every query.
    pub removed: bool,
}

#[derive(Default, Clone, Serialize, Deserialize)]
pub struct ExtStat {
    pub bytes: u64,
    pub count: u64,
}

pub struct Progress {
    pub files: AtomicU64,
    pub dirs: AtomicU64,
    pub bytes: AtomicU64,
    pub denied: AtomicU64,
    pub cancel: AtomicBool,
    pub current: Mutex<String>,
}

impl Progress {
    pub fn new() -> Self {
        Self {
            files: AtomicU64::new(0),
            dirs: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            denied: AtomicU64::new(0),
            cancel: AtomicBool::new(false),
            current: Mutex::new(String::new()),
        }
    }
}

/// Serialisable so the command line can save a scan to a file and query it later.
#[derive(Serialize, Deserialize)]
pub struct Scan {
    /// The scanned locations; more than one means node 0 is a synthetic "All drives" root.
    pub roots: Vec<String>,
    pub root: String,
    pub excluded: Vec<String>,
    pub nodes: Vec<Node>,
    pub exts: HashMap<String, ExtStat>,
    /// Bytes by last-write month; index 0 is the current month.
    pub months: Vec<u64>,
    pub months_older: u64,
    pub age_cat: [[u64; CATS]; AGES],
    /// Last-opened bucket × category, from drives whose last-opened times are usable.
    pub used_age_cat: [[u64; CATS]; AGES],
    /// Where last-opened times came from and how far to trust them, one per root.
    pub used_sources: Vec<UsedSource>,
    pub cloud_bytes: u64,
    pub cloud_files: u64,
    pub denied: u64,
    pub scanned_at: i64,
    pub duration_ms: u64,
    /// Every file of at least `index_min` bytes, for finding duplicates. Kept for the session.
    pub files: Vec<FileEntry>,
    pub index_min: u64,
}

/// Files below this size stay out of the file index unless the scan asks otherwise.
pub const DEFAULT_INDEX_MIN: u64 = 1 << 20;

/// What a scan collects besides folder totals.
#[derive(Clone, Copy)]
pub struct Options {
    /// Smallest file kept in the file index (`Scan::files`).
    pub index_min: u64,
}

impl Default for Options {
    fn default() -> Self {
        Self { index_min: DEFAULT_INDEX_MIN }
    }
}

/// One file in the scan's file index.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FileEntry {
    /// The folder it sits in.
    pub node: u32,
    pub name: Box<str>,
    pub size: u64,
    /// Last write time, seconds since the Unix epoch.
    pub mtime: i64,
    /// Last opened (issue #6), or the last write when no open was recorded, as the scan counted it.
    pub opened: i64,
    /// File ID (Windows, 0 on FAT) or inode (macOS, Linux). Same ID in one drive = same file.
    pub file_id: u128,
    /// A cloud-only placeholder: listed, never read.
    pub cloud: bool,
    /// The system reports more than one hard link (macOS, Linux). Not counted again in sizes.
    pub multi_link: bool,
}

/// The lower-cased extension the scanner files a name under ("" when none).
pub fn ext_of(name: &str) -> String {
    match name.rfind('.') {
        Some(i) if i > 0 && name.len() - i <= 16 => name[i + 1..].to_ascii_lowercase(),
        _ => String::new(),
    }
}

/// What every worker accumulates locally and merges once per directory.
struct Globals {
    exts: Mutex<HashMap<String, ExtStat>>,
    months: Mutex<(Vec<u64>, u64)>,
    age_cat: Mutex<[[u64; CATS]; AGES]>,
    cloud: Mutex<(u64, u64)>,
    /// Hard-linked files already counted, by (device, inode). Unix only.
    links: Mutex<HashSet<(u64, u64)>>,
}

struct Ctx<'a> {
    now: i64,
    now_month: i64,
    progress: &'a Progress,
    g: Globals,
    exclude: HashSet<String>,
    /// Mount table for this scan, read once: workers borrow it, they never lock.
    fs: fsys::Devices,
    index_min: u64,
    /// macOS: Spotlight's last-used dates, which replace st_atime.
    spot: Option<opened::Spot>,
}

struct Tree {
    node: Node,
    kids: Vec<Tree>,
    /// This folder's files for the file index; `node` is filled in when flattening.
    files: Vec<FileEntry>,
    used: Tally,
}

fn walk(ctx: &Ctx, path: &str, name: String, depth: u16, dev: u64) -> Tree {
    let mut node = Node { name, depth, ..Default::default() };
    if ctx.progress.cancel.load(Relaxed) {
        return Tree { node, kids: Vec::new(), files: Vec::new(), used: Tally::default() };
    }
    let entries = match ctx.fs.list_dir(path, dev) {
        Ok(e) => e,
        Err(_) => {
            node.denied = true;
            ctx.progress.denied.fetch_add(1, Relaxed);
            return Tree { node, kids: Vec::new(), files: Vec::new(), used: Tally::default() };
        }
    };

    let mut subdirs = Vec::new();
    let mut local_ext: HashMap<String, ExtStat> = HashMap::new();
    let mut local_months: Vec<(usize, u64)> = Vec::new();
    let mut local_older = 0u64;
    let mut local_age_cat = [[0u64; CATS]; AGES];
    let (mut cloud_b, mut cloud_n) = (0u64, 0u64);
    let mut files = Vec::new();
    let mut used = Tally::default();
    let spot = ctx.spot.as_ref().map(|s| (s.dir(path), s.bundle_date(path)));

    for e in entries {
        if matches!(e.kind, EntryKind::File | EntryKind::Cloud) && e.size > 0 && e.size >= ctx.index_min {
            // Every link of a hard-linked file goes in, so duplicate finding can tell them apart.
            files.push(FileEntry {
                node: 0,
                name: e.name.as_str().into(),
                size: e.size,
                mtime: e.mtime,
                opened: match spot {
                    Some((dir, bundle)) => dir.and_then(|m| m.get(&e.name)).copied().unwrap_or(0).max(bundle),
                    None => e.atime,
                }
                .max(e.mtime),
                file_id: e.file_id,
                cloud: e.kind == EntryKind::Cloud,
                multi_link: e.hardlink.is_some(),
            });
        }
        match e.kind {
            EntryKind::Dir => {
                subdirs.push(e.name);
                continue;
            }
            EntryKind::Skip => continue,
            EntryKind::Cloud => {
                cloud_b += e.size;
                cloud_n += 1;
                continue;
            }
            EntryKind::File => {}
        }
        if let Some(key) = e.hardlink {
            if !ctx.g.links.lock().insert(key) {
                continue; // another link to this file was already counted
            }
        }
        let ext = ext_of(&e.name);
        let cat = category(&ext);
        let age = age_of(ctx.now, e.mtime);

        node.own_size += e.size;
        node.own_files += 1;
        node.age[age] += e.size;
        node.cat[cat] += e.size;
        node.newest = node.newest.max(e.mtime);
        local_age_cat[age][cat] += e.size;

        let atime = match spot {
            Some((dir, bundle)) => dir.and_then(|m| m.get(&e.name)).copied().unwrap_or(0).max(bundle),
            None => e.atime,
        };
        // Writing a file opens it; with no recorded open, last modified stands in.
        let opened_at = atime.max(e.mtime);
        let used_age = age_bucket(((ctx.now - opened_at) / 86_400).max(0));
        node.used_age[used_age] += e.size;
        node.newest_used = node.newest_used.max(opened_at);
        used.count(atime, e.mtime, e.btime, used_age, cat, e.size);

        let months_ago = months_ago(ctx.now_month, e.mtime);
        if months_ago < MONTHS {
            local_months.push((months_ago, e.size));
        } else {
            local_older += e.size;
        }
        let s = local_ext.entry(ext).or_default();
        s.bytes += e.size;
        s.count += 1;
    }

    let p = ctx.progress;
    p.files.fetch_add(node.own_files as u64, Relaxed);
    p.dirs.fetch_add(1, Relaxed);
    p.bytes.fetch_add(node.own_size, Relaxed);
    if let Some(mut cur) = p.current.try_lock() {
        cur.clear();
        cur.push_str(path);
    }

    {
        let mut g = ctx.g.exts.lock();
        for (k, v) in local_ext {
            let s = g.entry(k).or_default();
            s.bytes += v.bytes;
            s.count += v.count;
        }
    }
    if !local_months.is_empty() || local_older > 0 {
        let mut g = ctx.g.months.lock();
        for (i, b) in local_months {
            g.0[i] += b;
        }
        g.1 += local_older;
    }
    {
        let mut g = ctx.g.age_cat.lock();
        for a in 0..AGES {
            for c in 0..CATS {
                g[a][c] += local_age_cat[a][c];
            }
        }
    }
    if cloud_n > 0 {
        let mut g = ctx.g.cloud.lock();
        g.0 += cloud_b;
        g.1 += cloud_n;
    }

    let base = if path.ends_with(SEP) { path.to_string() } else { format!("{path}{SEP}") };
    let kids: Vec<Tree> = subdirs
        .into_par_iter()
        .filter_map(|name| {
            let child_path = format!("{base}{name}");
            if !ctx.exclude.is_empty() && ctx.exclude.contains(&fsys::norm_key(&child_path)) {
                return None;
            }
            Some(walk(ctx, &child_path, name, depth + 1, dev))
        })
        .collect();

    node.size = node.own_size;
    node.files = node.own_files as u64;
    absorb(&mut node, &kids);
    for k in &kids {
        used.add(&k.used);
    }
    Tree { node, kids, files, used }
}

fn flatten(tree: Tree, parent: u32, out: &mut Vec<Node>, index: &mut Vec<FileEntry>) -> u32 {
    let idx = out.len() as u32;
    let Tree { mut node, mut kids, files, .. } = tree;
    node.parent = parent;
    kids.sort_unstable_by(|a, b| b.node.size.cmp(&a.node.size));
    out.push(node);
    index.extend(files.into_iter().map(|f| FileEntry { node: idx, ..f }));
    let mut child_ids = Vec::with_capacity(kids.len());
    for k in kids {
        child_ids.push(flatten(k, idx, out, index));
    }
    out[idx as usize].children = child_ids;
    out[idx as usize].span = out.len() as u32 - idx;
    idx
}

/// Sums children into a parent, the same way `walk` does for real folders.
fn absorb(node: &mut Node, kids: &[Tree]) {
    for k in kids {
        let n = &k.node;
        node.size += n.size;
        node.files += n.files;
        node.dirs += n.dirs + 1;
        node.newest = node.newest.max(n.newest);
        node.newest_used = node.newest_used.max(n.newest_used);
        for i in 0..AGES {
            node.age[i] += n.age[i];
            node.used_age[i] += n.used_age[i];
        }
        for i in 0..CATS {
            node.cat[i] += n.cat[i];
        }
    }
}

pub const ALL_DRIVES: &str = "All drives";

/// Age bucket of a file last written at `mtime`, seen from `now`.
fn age_of(now: i64, mtime: i64) -> usize {
    age_bucket(((now - mtime) / 86_400).max(0))
}

/// The month index (year * 12 + month - 1) of a Unix time.
fn month_of(t: i64) -> i64 {
    let (y, m) = civil(t.div_euclid(86_400));
    y * 12 + m - 1
}

/// How many months before `now_month` a file last written at `mtime` falls.
fn months_ago(now_month: i64, mtime: i64) -> usize {
    (now_month - month_of(mtime)).max(0) as usize
}

/// Walks `roots`, measuring every age and month bucket from now.
pub fn run(roots: &[String], exclude: &[String], progress: &Progress) -> Scan {
    run_at(roots, exclude, progress, now_unix())
}

/// `run` with an explicit `now`: the instant every age and month bucket is
/// measured from. A second walk of an already-scanned folder (the trash tally)
/// passes the scan's own `scanned_at`, so its buckets line up with the scan's.
pub fn run_at(roots: &[String], exclude: &[String], progress: &Progress, now: i64) -> Scan {
    run_with(roots, exclude, progress, Options::default(), now)
}

/// The full form: also says how small a file the file index keeps.
pub fn run_with(roots: &[String], exclude: &[String], progress: &Progress, opts: Options, now: i64) -> Scan {
    let started = std::time::Instant::now();
    // Each root's last-opened source, judged before reading any file (macOS: one Spotlight query).
    let (bases, spot) = opened::prepare(roots);
    let ctx = Ctx {
        now,
        now_month: month_of(now),
        index_min: opts.index_min.max(1),
        progress,
        g: Globals {
            exts: Mutex::new(HashMap::new()),
            months: Mutex::new((vec![0; MONTHS], 0)),
            age_cat: Mutex::new([[0; CATS]; AGES]),
            cloud: Mutex::new((0, 0)),
            links: Mutex::new(HashSet::new()),
        },
        exclude: exclude.iter().map(|p| fsys::norm_key(p)).collect(),
        fs: fsys::Devices::new(),
        spot,
    };
    let check_opens = cfg!(windows);
    let mut used_sources = Vec::with_capacity(roots.len());

    // Directory listing is I/O bound; more threads than cores keeps NVMe queues full.
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(8) * 2;
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads.clamp(4, 48))
        .stack_size(8 * 1024 * 1024)
        .build()
        .expect("thread pool");
    let tree = pool.install(|| {
        if roots.len() == 1 {
            let r = &roots[0];
            let t = walk(&ctx, r, r.clone(), 0, ctx.fs.device_of(r));
            used_sources.push(opened::decide(r, bases[0], &t.used, check_opens));
            t
        } else {
            // One synthetic root with each drive as a child, scanned in parallel.
            let mut kids: Vec<Tree> = roots
                .par_iter()
                .map(|r| walk(&ctx, r, r.clone(), 1, ctx.fs.device_of(r)))
                .collect();
            for ((r, b), k) in roots.iter().zip(&bases).zip(&kids) {
                used_sources.push(opened::decide(r, *b, &k.used, check_opens));
            }
            kids.retain(|k| !k.node.denied || k.node.size > 0);
            let mut node = Node { name: ALL_DRIVES.to_string(), ..Default::default() };
            absorb(&mut node, &kids);
            Tree { node, kids, files: Vec::new(), used: Tally::default() }
        }
    });
    let mut used_age_cat = [[0u64; CATS]; AGES];
    for src in used_sources.iter().filter(|s| s.usable()) {
        for a in 0..AGES {
            for c in 0..CATS {
                used_age_cat[a][c] += src.age_cat[a][c];
            }
        }
    }
    let root = if roots.len() == 1 { roots[0].clone() } else { ALL_DRIVES.to_string() };

    let mut nodes = Vec::with_capacity(progress.dirs.load(Relaxed) as usize + 1);
    let mut files = Vec::new();
    flatten(tree, u32::MAX, &mut nodes, &mut files);
    files.shrink_to_fit();

    let g = ctx.g;
    let (months, months_older) = g.months.into_inner();
    let (cloud_bytes, cloud_files) = g.cloud.into_inner();
    Scan {
        roots: roots.to_vec(),
        root,
        excluded: exclude.to_vec(),
        nodes,
        exts: g.exts.into_inner(),
        months,
        months_older,
        age_cat: g.age_cat.into_inner(),
        used_age_cat,
        used_sources,
        cloud_bytes,
        cloud_files,
        denied: progress.denied.load(Relaxed),
        scanned_at: now,
        duration_ms: started.elapsed().as_millis() as u64,
        files,
        index_min: ctx.index_min,
    }
}

impl Scan {
    pub fn is_multi(&self) -> bool {
        self.roots.len() > 1
    }

    pub fn path_of(&self, mut idx: u32) -> String {
        if idx == 0 && self.is_multi() {
            return ALL_DRIVES.to_string();
        }
        let mut parts = Vec::new();
        while idx != u32::MAX {
            let n = &self.nodes[idx as usize];
            if !(idx == 0 && self.is_multi()) {
                parts.push(n.name.as_str());
            }
            idx = n.parent;
        }
        parts.reverse();
        let mut s = String::new();
        for (i, p) in parts.iter().enumerate() {
            if i > 0 && !s.ends_with(SEP) {
                s.push(SEP);
            }
            s.push_str(p);
        }
        s
    }

    /// Takes a folder out of the tree after it was moved to the trash:
    /// its totals come off every ancestor and the whole subtree stops showing up.
    pub fn remove(&mut self, id: u32) {
        let Some(n) = self.nodes.get(id as usize).cloned() else { return };
        if id == 0 || n.removed {
            return;
        }
        for i in id as usize..(id + n.span) as usize {
            self.nodes[i].removed = true;
        }
        self.files.retain(|f| f.node < id || f.node >= id + n.span);
        let mut p = n.parent;
        let mut first = true;
        while p != u32::MAX {
            let a = &mut self.nodes[p as usize];
            if first {
                a.children.retain(|&c| c != id);
                first = false;
            }
            a.size = a.size.saturating_sub(n.size);
            a.files = a.files.saturating_sub(n.files);
            a.dirs = a.dirs.saturating_sub(n.dirs + 1);
            for i in 0..AGES {
                a.age[i] = a.age[i].saturating_sub(n.age[i]);
                a.used_age[i] = a.used_age[i].saturating_sub(n.used_age[i]);
            }
            for i in 0..CATS {
                a.cat[i] = a.cat[i].saturating_sub(n.cat[i]);
            }
            p = a.parent;
        }
        // Children lists are size-sorted; one parent changed size, re-sort its parent.
        let parent = n.parent;
        if parent != u32::MAX {
            let gp = self.nodes[parent as usize].parent;
            if gp != u32::MAX {
                let mut kids = std::mem::take(&mut self.nodes[gp as usize].children);
                kids.sort_unstable_by(|&a, &b| self.nodes[b as usize].size.cmp(&self.nodes[a as usize].size));
                self.nodes[gp as usize].children = kids;
            }
        }
    }

    /// `remove` keeps the tree honest, but four aggregates have no per-node
    /// breakdown: extensions, bytes by month, the age × type matrix, and the
    /// cloud totals. A folder that left the disk still counts in all of them,
    /// so a fresh tally of what was trashed is subtracted here.
    ///
    /// Hard links: the tally dedups them against itself only, while the scan
    /// deduped them across every root. A file in the trashed folder that has
    /// another link outside it was counted by the scan under the first path it
    /// reached, so subtracting this tally can take its bytes off a second time.
    /// The error is bounded by such files and a fresh scan clears it.
    pub fn subtract_trashed(&mut self, gone: &Scan) {
        let mut empty: Vec<&str> = Vec::new();
        for (ext, g) in &gone.exts {
            if let Some(e) = self.exts.get_mut(ext) {
                e.bytes = e.bytes.saturating_sub(g.bytes);
                e.count = e.count.saturating_sub(g.count);
                if e.bytes == 0 && e.count == 0 {
                    empty.push(ext.as_str());
                }
            }
        }
        for ext in empty {
            self.exts.remove(ext);
        }
        for (mine, theirs) in self.months.iter_mut().zip(&gone.months) {
            *mine = mine.saturating_sub(*theirs);
        }
        self.months_older = self.months_older.saturating_sub(gone.months_older);
        for a in 0..AGES {
            for c in 0..CATS {
                self.age_cat[a][c] = self.age_cat[a][c].saturating_sub(gone.age_cat[a][c]);
                self.used_age_cat[a][c] = self.used_age_cat[a][c].saturating_sub(gone.used_age_cat[a][c]);
            }
        }
        self.cloud_bytes = self.cloud_bytes.saturating_sub(gone.cloud_bytes);
        self.cloud_files = self.cloud_files.saturating_sub(gone.cloud_files);
        self.denied = self.denied.saturating_sub(gone.denied);
    }

    /// A tally is only subtracted when the folder still matches what was scanned
    /// to within 5%. The subtraction only makes sense when the folder holds the
    /// bytes the scan counted: a folder that changed since then would subtract
    /// more than the scan added and skew the totals of folders it has nothing to
    /// do with, so the caller skips the subtraction instead and the folder keeps
    /// its stale contribution until the next scan.
    pub fn comparable_tally(scanned: u64, on_disk: u64) -> bool {
        scanned == 0 || scanned.abs_diff(on_disk) * 20 <= scanned
    }

    /// Takes a file out of the file index only, leaving every total alone. For another
    /// name of a file whose size the scan already counted once (a hard link on macOS or Linux).
    pub fn forget_file(&mut self, node: u32, name: &str) {
        self.files.retain(|f| !(f.node == node && &*f.name == name));
    }

    /// The full path of a file in the index.
    pub fn file_path(&self, f: &FileEntry) -> String {
        let mut p = self.path_of(f.node);
        if !p.ends_with(SEP) {
            p.push(SEP);
        }
        p.push_str(&f.name);
        p
    }

    /// Takes one file out of the scan after it was moved to the trash: its size comes
    /// off its folder and every folder above, and off the file-type, age and timeline
    /// totals, so every tab updates without a rescan. Only files in the file index can
    /// be removed this way. Returns the entry, or None when it isn't in the index.
    pub fn remove_file(&mut self, node: u32, name: &str) -> Option<FileEntry> {
        let i = self.files.iter().position(|f| f.node == node && &*f.name == name)?;
        let f = self.files.remove(i);
        if (node as usize) >= self.nodes.len() || self.nodes[node as usize].removed {
            return Some(f);
        }
        if f.cloud {
            self.cloud_bytes = self.cloud_bytes.saturating_sub(f.size);
            self.cloud_files = self.cloud_files.saturating_sub(1);
            return Some(f);
        }
        let ext = ext_of(&f.name);
        let cat = category(&ext);
        // Bucket the file the way the scan did: by age at scan time.
        let age = age_of(self.scanned_at, f.mtime);
        if let Some(s) = self.exts.get_mut(&ext) {
            s.bytes = s.bytes.saturating_sub(f.size);
            s.count = s.count.saturating_sub(1);
            if s.count == 0 {
                self.exts.remove(&ext);
            }
        }
        self.age_cat[age][cat] = self.age_cat[age][cat].saturating_sub(f.size);
        // Last opened (issue #6): the same file comes off the last-opened buckets too.
        let used = age_of(self.scanned_at, f.opened);
        self.used_age_cat[used][cat] = self.used_age_cat[used][cat].saturating_sub(f.size);
        let ago = months_ago(month_of(self.scanned_at), f.mtime);
        match self.months.get_mut(ago) {
            Some(m) => *m = m.saturating_sub(f.size),
            None => self.months_older = self.months_older.saturating_sub(f.size),
        }

        let own = &mut self.nodes[node as usize];
        own.own_size = own.own_size.saturating_sub(f.size);
        own.own_files = own.own_files.saturating_sub(1);
        let mut p = node;
        while p != u32::MAX {
            let a = &mut self.nodes[p as usize];
            a.size = a.size.saturating_sub(f.size);
            a.files = a.files.saturating_sub(1);
            a.age[age] = a.age[age].saturating_sub(f.size);
            a.used_age[used] = a.used_age[used].saturating_sub(f.size);
            a.cat[cat] = a.cat[cat].saturating_sub(f.size);
            p = a.parent;
        }
        // Every folder on the way up shrank: keep each one's place among its siblings.
        let mut p = node;
        while p != u32::MAX {
            let parent = self.nodes[p as usize].parent;
            if parent != u32::MAX {
                let mut kids = std::mem::take(&mut self.nodes[parent as usize].children);
                kids.sort_unstable_by(|&a, &b| self.nodes[b as usize].size.cmp(&self.nodes[a as usize].size));
                self.nodes[parent as usize].children = kids;
            }
            p = parent;
        }
        Some(f)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_totals(exts: &[(&str, u64, u64)], month0: u64, age_cat_cell: u64) -> Scan {
        let mut months = vec![0; MONTHS];
        months[0] = month0;
        let mut age_cat = [[0; CATS]; AGES];
        age_cat[2][4] = age_cat_cell;
        let mut map = std::collections::HashMap::new();
        for (ext, bytes, count) in exts {
            map.insert(ext.to_string(), ExtStat { bytes: *bytes, count: *count });
        }
        Scan {
            roots: Vec::new(),
            root: "/".to_string(),
            excluded: Vec::new(),
            nodes: Vec::new(),
            exts: map,
            months,
            months_older: 0,
            age_cat,
            used_age_cat: [[0; CATS]; AGES],
            used_sources: Vec::new(),
            cloud_bytes: 0,
            cloud_files: 0,
            denied: 0,
            scanned_at: 0,
            duration_ms: 0,
            files: Vec::new(),
            index_min: 0,
        }
    }

    #[test]
    fn subtract_trashed_removes_global_contributions() {
        let mut parent = with_totals(&[("mp4", 100, 2), ("iso", 40, 1)], 50, 70);
        let gone = with_totals(&[("mp4", 60, 1)], 20, 7);

        parent.subtract_trashed(&gone);

        assert_eq!(parent.exts["mp4"].bytes, 40);
        assert_eq!(parent.exts["mp4"].count, 1);
        assert_eq!(parent.exts["iso"].bytes, 40, "an extension the folder did not use is untouched");
        assert_eq!(parent.months[0], 30);
        assert_eq!(parent.age_cat[2][4], 63);
    }

    #[test]
    fn subtract_trashed_drops_an_extension_that_is_gone() {
        let mut parent = with_totals(&[("mp4", 60, 1)], 20, 7);
        let gone = with_totals(&[("mp4", 60, 1)], 20, 7);

        parent.subtract_trashed(&gone);

        assert!(!parent.exts.contains_key("mp4"), "a fully removed extension leaves the table");
        assert_eq!(parent.months[0], 0);
        assert_eq!(parent.age_cat[2][4], 0);
    }

    #[test]
    fn comparable_tally_gives_up_when_the_folder_moved_on() {
        assert!(Scan::comparable_tally(1000, 1000));
        assert!(Scan::comparable_tally(1000, 1050), "5% is still the same folder");
        assert!(Scan::comparable_tally(1000, 950));
        assert!(!Scan::comparable_tally(1000, 1051));
        assert!(!Scan::comparable_tally(1000, 949));
        assert!(!Scan::comparable_tally(1000, 1100));
        assert!(!Scan::comparable_tally(1000, 500));
        assert!(Scan::comparable_tally(0, 500), "an empty folder has nothing to skew");
    }

    #[test]
    fn subtract_trashed_never_underflows() {
        let mut parent = with_totals(&[("mp4", 10, 1)], 5, 3);
        let gone = with_totals(&[("mp4", 99, 9)], 99, 99);

        parent.subtract_trashed(&gone);

        assert!(parent.exts.get("mp4").map_or(true, |e| e.bytes == 0));
        assert_eq!(parent.months[0], 0);
        assert_eq!(parent.age_cat[2][4], 0);
        assert_eq!(parent.months_older, 0);
    }
}

#[cfg(test)]
pub(crate) mod testkit {
    use super::*;
    use std::path::{Path, PathBuf};

    /// A fresh folder under the system temp folder, removed when dropped.
    pub(crate) struct TempTree(pub PathBuf);

    impl TempTree {
        pub(crate) fn new(tag: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("superblock-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        pub(crate) fn file(&self, rel: &str, bytes: &[u8]) -> PathBuf {
            let p = self.0.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, bytes).unwrap();
            p
        }

        pub(crate) fn path(&self) -> String {
            self.0.to_string_lossy().into_owned()
        }

        pub(crate) fn scan(&self, index_min: u64) -> Scan {
            run_with(&[self.path()], &[], &Progress::new(), Options { index_min }, now_unix())
        }
    }

    impl Drop for TempTree {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn node_named(s: &Scan, name: &str) -> u32 {
        s.nodes.iter().position(|n| n.name == name).unwrap() as u32
    }

    #[test]
    fn file_index_keeps_files_at_or_above_the_threshold() {
        let t = TempTree::new("index");
        t.file("a/big.mp4", &vec![7u8; 3000]);
        t.file("a/small.txt", &vec![1u8; 10]);
        t.file("b/c/mid.zip", &vec![2u8; 2000]);
        t.file("empty.bin", b"");
        let s = t.scan(2000);
        let mut names: Vec<_> = s.files.iter().map(|f| f.name.to_string()).collect();
        names.sort();
        assert_eq!(names, ["big.mp4", "mid.zip"]);
        let big = s.files.iter().find(|f| &*f.name == "big.mp4").unwrap();
        assert_eq!(s.nodes[big.node as usize].name, "a");
        assert_eq!(s.file_path(big), Path::new(&t.path()).join("a").join("big.mp4").to_string_lossy());
        assert_eq!(big.size, 3000);
        assert!(big.file_id != 0 || cfg!(windows), "inode known on unix");
    }

    #[test]
    fn removing_a_folder_prunes_its_index_entries() {
        let t = TempTree::new("index-remove");
        t.file("a/x.bin", &vec![1u8; 100]);
        t.file("a/deep/y.bin", &vec![1u8; 100]);
        t.file("b/z.bin", &vec![1u8; 100]);
        let mut s = t.scan(1);
        assert_eq!(s.files.len(), 3);
        let a = node_named(&s, "a");
        s.remove(a);
        assert_eq!(s.files.iter().map(|f| &*f.name).collect::<Vec<_>>(), ["z.bin"]);
    }

    #[test]
    fn removing_one_file_updates_every_total() {
        let t = TempTree::new("remove-file");
        t.file("a/deep/movie.mp4", &vec![1u8; 5000]);
        t.file("a/deep/keep.mp4", &vec![1u8; 100]);
        t.file("b/notes.txt", &vec![1u8; 3000]);
        let mut s = t.scan(1);
        let deep = node_named(&s, "deep");
        let a = node_named(&s, "a");
        let before_root = s.nodes[0].size;
        let video = category("mp4");
        let before_cat = s.nodes[0].cat[video];
        let before_ext = s.exts["mp4"].clone();
        let age_total: u64 = s.age_cat.iter().map(|r| r.iter().sum::<u64>()).sum();
        let months_total: u64 = s.months.iter().sum::<u64>() + s.months_older;

        let gone = s.remove_file(deep, "movie.mp4").expect("in the index");
        assert_eq!(gone.size, 5000);
        assert_eq!(s.nodes[0].size, before_root - 5000);
        assert_eq!(s.nodes[a as usize].size, 100);
        assert_eq!(s.nodes[deep as usize].own_size, 100);
        assert_eq!(s.nodes[deep as usize].own_files, 1);
        assert_eq!(s.nodes[0].files, 2);
        assert_eq!(s.nodes[0].cat[video], before_cat - 5000);
        assert_eq!(s.exts["mp4"].bytes, before_ext.bytes - 5000);
        assert_eq!(s.exts["mp4"].count, before_ext.count - 1);
        assert_eq!(s.age_cat.iter().map(|r| r.iter().sum::<u64>()).sum::<u64>(), age_total - 5000);
        assert_eq!(s.months.iter().sum::<u64>() + s.months_older, months_total - 5000);
        assert_eq!(s.nodes[0].age.iter().sum::<u64>(), s.nodes[0].size);
        // b (3000) is now bigger than a (100): the root's children are re-sorted.
        assert_eq!(s.nodes[s.nodes[0].children[0] as usize].name, "b");
        assert!(s.remove_file(deep, "movie.mp4").is_none(), "only once");
    }
}
