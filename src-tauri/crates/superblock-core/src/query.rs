//! Read-only views over a finished scan, shaped for the UI.

use crate::fsys;
use crate::scan::{category, now_unix, Node, Scan, AGES, CATS};

const YEAR: i64 = 365 * 86_400;

/// A folder is dormant when nothing anywhere inside it was written for a year.
pub fn is_dormant(n: &Node, now: i64) -> bool {
    n.newest > 0 && now - n.newest > YEAR
}

/// Disk totals when the scan covers whole drives (or all of them).
fn disk_for(scan: &Scan) -> (Option<u64>, Option<u64>) {
    let drives = fsys::list_drives();
    let mut total = 0;
    let mut free = 0;
    for r in &scan.roots {
        match drives.iter().find(|d| fsys::norm_key(&d.root) == fsys::norm_key(r)) {
            Some(d) => {
                total += d.total;
                free += d.free;
            }
            None => return (None, None),
        }
    }
    (Some(total), Some(free))
}
use serde::{Deserialize, Serialize};

#[derive(Serialize, Clone)]
pub struct ExtRow {
    pub ext: String,
    pub cat: usize,
    pub bytes: u64,
    pub count: u64,
}

#[derive(Serialize, Clone)]
pub struct DepthRow {
    pub bytes: u64,
    pub folders: u64,
}

#[derive(Serialize, Clone)]
pub struct Summary {
    pub root: String,
    pub roots: Vec<String>,
    pub excluded: Vec<String>,
    /// Bytes in folders where nothing was written for a year (outermost such folders only).
    pub dormant_bytes: u64,
    pub dormant_folders: u64,
    pub scanned_at: i64,
    pub duration_ms: u64,
    pub total: u64,
    pub files: u64,
    pub dirs: u64,
    pub denied: u64,
    pub cloud_bytes: u64,
    pub cloud_files: u64,
    pub disk_total: Option<u64>,
    pub disk_free: Option<u64>,
    pub cats: [u64; CATS],
    pub cat_files: [u64; CATS],
    pub ages: [u64; AGES],
    pub age_cat: [[u64; CATS]; AGES],
    pub exts: Vec<ExtRow>,
    pub ext_count: usize,
    pub months: Vec<u64>,
    pub months_older: u64,
    pub depth: Vec<DepthRow>,
    /// (% of folders, % of bytes) along the Lorenz curve of direct folder sizes.
    pub pareto: Vec<[f32; 2]>,
    /// Share of folders needed to hold 50 / 80 / 90 / 99 % of bytes.
    pub pareto_marks: [f32; 4],
    pub empty_folders: u64,
    pub hotspots: u64,
}

pub fn summary(scan: &Scan) -> Summary {
    let root = &scan.nodes[0];
    let (disk_total, disk_free) = disk_for(scan);
    let now = now_unix();

    let mut cat_files = [0u64; CATS];
    let mut exts: Vec<ExtRow> = scan
        .exts
        .iter()
        .map(|(e, s)| {
            let cat = category(e);
            cat_files[cat] += s.count;
            ExtRow { ext: e.clone(), cat, bytes: s.bytes, count: s.count }
        })
        .collect();
    exts.sort_unstable_by(|a, b| b.bytes.cmp(&a.bytes));
    let ext_count = exts.len();
    exts.truncate(80);

    let mut depth: Vec<DepthRow> = Vec::new();
    let mut own: Vec<u64> = Vec::with_capacity(scan.nodes.len());
    let mut empty_folders = 0;
    let (mut dormant_bytes, mut dormant_folders) = (0u64, 0u64);
    for n in scan.nodes.iter().filter(|n| !n.removed) {
        if is_dormant(n, now) {
            dormant_folders += 1;
            let parent_dormant = n.parent != u32::MAX && is_dormant(&scan.nodes[n.parent as usize], now);
            if !parent_dormant {
                dormant_bytes += n.size;
            }
        }
        let d = n.depth as usize;
        if depth.len() <= d {
            depth.resize_with(d + 1, || DepthRow { bytes: 0, folders: 0 });
        }
        depth[d].bytes += n.own_size;
        depth[d].folders += 1;
        own.push(n.own_size);
        if n.files == 0 && n.children.is_empty() && !n.denied {
            empty_folders += 1;
        }
    }

    own.sort_unstable_by(|a, b| b.cmp(a));
    let total_own: u64 = own.iter().sum::<u64>().max(1);
    let count = own.len().max(1);
    let mut pareto = Vec::with_capacity(101);
    let mut marks = [100f32; 4];
    let targets = [0.5, 0.8, 0.9, 0.99];
    let mut acc = 0u64;
    let mut next_point = 0usize;
    for (i, b) in own.iter().enumerate() {
        acc += b;
        let share = acc as f64 / total_own as f64;
        let x = (i + 1) as f64 / count as f64;
        for (t, m) in targets.iter().zip(marks.iter_mut()) {
            if share >= *t && *m >= 100.0 {
                *m = (x * 100.0) as f32;
            }
        }
        // Sample densely near the head, where the curve bends.
        while next_point <= 100 && x * 100.0 >= pareto_x(next_point) {
            pareto.push([(x * 100.0) as f32, (share * 100.0) as f32]);
            next_point += 1;
        }
    }

    let threshold = root.size / 10_000;
    let hotspots = scan.nodes.iter().skip(1).filter(|n| !n.removed && is_hotspot(scan, n, threshold)).count() as u64;

    Summary {
        root: scan.root.clone(),
        roots: scan.roots.clone(),
        excluded: scan.excluded.clone(),
        dormant_bytes,
        dormant_folders,
        scanned_at: scan.scanned_at,
        duration_ms: scan.duration_ms,
        total: root.size,
        files: root.files,
        dirs: root.dirs,
        denied: scan.denied,
        cloud_bytes: scan.cloud_bytes,
        cloud_files: scan.cloud_files,
        disk_total,
        disk_free,
        cats: root.cat,
        cat_files,
        ages: root.age,
        age_cat: scan.age_cat,
        exts,
        ext_count,
        months: scan.months.clone(),
        months_older: scan.months_older,
        depth,
        pareto,
        pareto_marks: marks,
        empty_folders,
        hotspots,
    }
}

/// x positions (in % of folders) for 101 samples, log-spaced from 0.01 % to 100 %.
fn pareto_x(i: usize) -> f64 {
    10f64.powf(-2.0 + 4.0 * i as f64 / 100.0)
}

/// A hotspot is a folder where the bytes actually live: big enough to matter,
/// and no single child folder accounts for half of it.
pub fn is_hotspot(scan: &Scan, n: &Node, threshold: u64) -> bool {
    if n.size < threshold.max(1) {
        return false;
    }
    let biggest_child = n.children.first().map(|&c| scan.nodes[c as usize].size).unwrap_or(0);
    biggest_child * 2 < n.size
}

#[derive(Serialize)]
pub struct FolderRow {
    pub id: u32,
    pub name: String,
    pub path: String,
    pub depth: u16,
    pub size: u64,
    pub own_size: u64,
    pub own_files: u32,
    pub files: u64,
    pub dirs: u64,
    pub newest: i64,
    pub denied: bool,
    pub age: [u64; AGES],
    pub cat: [u64; CATS],
    pub children: usize,
    /// The value the list was ranked by.
    pub key: u64,
}

fn row(scan: &Scan, id: u32, key: u64) -> FolderRow {
    let n = &scan.nodes[id as usize];
    FolderRow {
        id,
        name: n.name.clone(),
        path: scan.path_of(id),
        depth: n.depth,
        size: n.size,
        own_size: n.own_size,
        own_files: n.own_files,
        files: n.files,
        dirs: n.dirs,
        newest: n.newest,
        denied: n.denied,
        age: n.age,
        cat: n.cat,
        children: n.children.len(),
        key,
    }
}

#[derive(Deserialize)]
pub struct Query {
    /// "total" | "hotspot" | "own"
    pub mode: String,
    /// "size" | "cold" | "dormant" | "cat" | "files"
    pub sort: String,
    pub cat: Option<usize>,
    pub min_depth: Option<u16>,
    pub max_depth: Option<u16>,
    pub search: Option<String>,
    pub within: Option<u32>,
    pub limit: Option<usize>,
    /// Only folders whose size (own size in "own" mode) is at least this many bytes.
    #[serde(default)]
    pub min_size: Option<u64>,
}

#[derive(Serialize)]
pub struct TopResult {
    pub rows: Vec<FolderRow>,
    pub matched: usize,
    /// Sum of the ranked value across all matches (not just the returned rows).
    pub matched_key_sum: u64,
}

pub fn top_folders(scan: &Scan, q: &Query) -> TopResult {
    let root_size = scan.nodes[0].size;
    let (start, end) = match q.within {
        Some(w) if (w as usize) < scan.nodes.len() => {
            let n = &scan.nodes[w as usize];
            (w as usize, w as usize + n.span as usize)
        }
        _ => (0, scan.nodes.len()),
    };
    let search = q.search.as_deref().map(str::to_lowercase).filter(|s| !s.is_empty());
    let min_d = q.min_depth.unwrap_or(0);
    let max_d = q.max_depth.unwrap_or(u16::MAX);
    let threshold = root_size / 10_000;
    // In an "All drives" scan the drives sit at depth 1 under a synthetic root.
    // Ranking the whole scan should count depth from each drive and never list the drives themselves.
    let drive_level = scan.is_multi() && q.within.is_none();
    let base_depth = if drive_level { 1 } else { scan.nodes[start].depth };
    let now = now_unix();

    let mut hits: Vec<(u64, u32)> = Vec::new();
    for i in start..end.min(scan.nodes.len()) {
        let n = &scan.nodes[i];
        if n.removed {
            continue;
        }
        if drive_level && n.depth <= 1 {
            continue;
        }
        let rel = n.depth.saturating_sub(base_depth);
        if i == start && q.within.is_some() {
            continue; // the folder itself is shown as the header, not a row
        }
        if rel < min_d || rel > max_d {
            continue;
        }
        match q.mode.as_str() {
            "hotspot" if i == 0 || !is_hotspot(scan, n, threshold) => continue,
            _ => {}
        }
        let size = if q.mode == "own" { n.own_size } else { n.size };
        if q.min_size.is_some_and(|m| size < m) {
            continue;
        }
        let key = match q.sort.as_str() {
            "cold" => n.age[4] + n.age[5],
            "dormant" => {
                // Only the outermost dormant folder, so a dormant tree is listed once.
                let parent_dormant = n.parent != u32::MAX && is_dormant(&scan.nodes[n.parent as usize], now);
                if is_dormant(n, now) && !parent_dormant { n.size } else { 0 }
            }
            "cat" => n.cat[q.cat.unwrap_or(0).min(CATS - 1)],
            "files" => n.files,
            _ => size,
        };
        if key == 0 {
            continue;
        }
        if let Some(s) = &search {
            if !n.name.to_lowercase().contains(s.as_str()) {
                continue;
            }
        }
        hits.push((key, i as u32));
    }
    let matched = hits.len();
    let matched_key_sum = hits.iter().map(|h| h.0).sum();
    let limit = q.limit.unwrap_or(300).min(5_000);
    if hits.len() > limit {
        hits.select_nth_unstable_by(limit, |a, b| b.0.cmp(&a.0));
        hits.truncate(limit);
    }
    hits.sort_unstable_by(|a, b| b.0.cmp(&a.0));
    TopResult {
        rows: hits.into_iter().map(|(k, id)| row(scan, id, k)).collect(),
        matched,
        matched_key_sum,
    }
}

#[derive(Serialize)]
pub struct Crumb {
    pub id: u32,
    pub name: String,
}

#[derive(Serialize)]
pub struct Detail {
    pub folder: FolderRow,
    pub crumbs: Vec<Crumb>,
    pub children: Vec<FolderRow>,
}

pub fn detail(scan: &Scan, id: u32) -> Option<Detail> {
    let n = scan.nodes.get(id as usize)?;
    let mut crumbs = Vec::new();
    let mut p = n.parent;
    while p != u32::MAX {
        crumbs.push(Crumb { id: p, name: scan.nodes[p as usize].name.clone() });
        p = scan.nodes[p as usize].parent;
    }
    crumbs.reverse();
    let children = n
        .children
        .iter()
        .take(200)
        .map(|&c| row(scan, c, scan.nodes[c as usize].size))
        .collect();
    Some(Detail { folder: row(scan, id, n.size), crumbs, children })
}
