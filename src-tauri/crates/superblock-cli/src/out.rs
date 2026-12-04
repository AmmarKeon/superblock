//! Every JSON document the CLI prints, and the plain-text rendering used on a terminal.
//!
//! The doc comments here are the field documentation: `superblock schema` prints them
//! as JSON Schema descriptions, and docs/cli.md repeats them.

use schemars::JsonSchema;
use serde::Serialize;
use serde_json::Value;
use superblock_core::history::{Growth, IndexEntry};
use superblock_core::query::{is_dormant, is_hotspot};
use superblock_core::scan::{now_unix, Scan, AGES, CATS};

/// Version of every JSON shape below. Bumped only when a field changes meaning or is removed.
pub const SCHEMA: u32 = 1;

/// Short keys for the nine categories, in the order of every `cat[9]` array.
pub const CAT_KEYS: [&str; CATS] = ["video", "apps", "images", "archives", "audio", "documents", "code", "cache", "other"];
/// The names the app shows for the categories.
pub const CAT_NAMES: [&str; CATS] = [
    "Video",
    "Apps & games",
    "Images & 3D",
    "Archives & disks",
    "Audio",
    "Documents",
    "Code & data",
    "Cache, temp & logs",
    "Other",
];
/// Short keys for the six age buckets, in the order of every `age[6]` array.
pub const AGE_KEYS: [&str; AGES] = ["week", "month", "6_months", "year", "1_3_years", "over_3_years"];
pub const AGE_NAMES: [&str; AGES] = ["This week", "This month", "Last 6 months", "Last year", "1–3 years", "Over 3 years"];

/// One folder from the scan. Field names match the app's engine (`query.rs`).
#[derive(Serialize, JsonSchema, Clone)]
pub struct Folder {
    /// Folder name (for a drive, its root such as `C:\`).
    pub name: String,
    /// Absolute path.
    pub path: String,
    /// Levels below the scan target; the target is 0 (in an All drives scan, drives are 1).
    pub depth: u16,
    /// Size: total bytes of every file anywhere inside.
    pub size: u64,
    /// Own size: bytes of the files directly inside, not in subfolders.
    pub own_size: u64,
    /// Files anywhere inside.
    pub files: u64,
    /// Files directly inside.
    pub own_files: u32,
    /// Folders anywhere inside.
    pub dirs: u64,
    /// Last change inside: newest last-modified time of any file inside, Unix seconds (0 when it holds no files).
    pub newest: i64,
    /// True when the scan was refused access to this folder ("not readable").
    pub denied: bool,
    /// Bytes per age bucket: this week, this month, last 6 months, last year, 1–3 years, over 3 years.
    pub age: [u64; AGES],
    /// Bytes per category: video, apps & games, images & 3D, archives & disks, audio, documents, code & data, cache/temp/logs, other.
    pub cat: [u64; CATS],
    /// Number of direct subfolders.
    pub children: usize,
    /// The value the list was ranked by (bytes, or a file count with `--rank files`).
    pub key: u64,
}

impl Folder {
    pub fn of(scan: &Scan, id: u32, key: u64) -> Self {
        let n = &scan.nodes[id as usize];
        Folder {
            name: n.name.clone(),
            path: scan.path_of(id),
            depth: n.depth,
            size: n.size,
            own_size: n.own_size,
            files: n.files,
            own_files: n.own_files,
            dirs: n.dirs,
            newest: n.newest,
            denied: n.denied,
            age: n.age,
            cat: n.cat,
            children: n.children.len(),
            key,
        }
    }
}

/// Drive figures. Present only when the scan target is whole drives.
#[derive(Serialize, JsonSchema, Clone)]
pub struct Disk {
    /// Drive capacity in bytes (all drives added up for an All drives scan).
    pub total: u64,
    pub used: u64,
    pub free: u64,
    /// Not visible to the scan: used minus scanned (system files, unreadable and skipped folders, allocation overhead).
    pub not_visible: u64,
    /// Counted more than once: scanned minus used, from hard-linked files reported once per link.
    pub counted_more_than_once: u64,
}

impl Disk {
    pub fn new(total: Option<u64>, free: Option<u64>, scanned: u64) -> Option<Self> {
        let (total, free) = (total?, free?);
        if total == 0 {
            return None;
        }
        let used = total.saturating_sub(free);
        Some(Disk {
            total,
            used,
            free,
            not_visible: used.saturating_sub(scanned),
            counted_more_than_once: scanned.saturating_sub(used),
        })
    }
}

/// Where the answer came from. Every query output starts with these.
#[derive(Serialize, JsonSchema, Clone)]
pub struct Source {
    /// Always 1 for this version of the output.
    pub schema: u32,
    /// The scan target: a drive, a folder, or "All drives".
    pub root: String,
    /// When the scan finished, Unix seconds.
    pub scanned_at: i64,
    /// The saved scan file read with `--from`, if any.
    pub from: Option<String>,
}

#[derive(Serialize, JsonSchema)]
pub struct DriveRow {
    /// Root path, e.g. `C:\` or `/Volumes/Data`.
    pub root: String,
    pub label: String,
    /// File system, e.g. NTFS, apfs, ext4.
    pub fs: String,
    /// fixed, removable, network, ram or optical (optical drives are not scanned by `all`).
    pub kind: String,
    pub total: u64,
    pub free: u64,
}

/// `superblock drives`
#[derive(Serialize, JsonSchema)]
pub struct DrivesOut {
    pub schema: u32,
    pub drives: Vec<DriveRow>,
}

/// `superblock scan`
#[derive(Serialize, JsonSchema)]
pub struct ScanOut {
    #[serde(flatten)]
    pub source: Source,
    /// The drives or folder walked.
    pub roots: Vec<String>,
    /// Folders the scan never read.
    pub skip_list: Vec<String>,
    pub duration_ms: u64,
    /// Scanned: size of the whole scan target, bytes.
    pub scanned: u64,
    pub files: u64,
    pub dirs: u64,
    /// Folders that were not readable.
    pub denied: u64,
    /// Cloud-only files: placeholders that use no local space, counted apart from all sizes.
    pub cloud_files: u64,
    pub cloud_bytes: u64,
    pub disk: Option<Disk>,
    /// Bytes in unchanged folders (nothing inside changed for over a year), outermost folders only.
    pub dormant_bytes: u64,
    /// Number of unchanged folders.
    pub dormant_folders: u64,
    /// Bytes in old files (last modified over a year ago), wherever they are.
    pub old_bytes: u64,
    /// Number of hotspots.
    pub hotspots: u64,
    pub empty_folders: u64,
    /// The file the scan was saved to (`--save`).
    pub saved: Option<String>,
    /// True when a Growth snapshot was saved to the app's history.
    pub history_saved: bool,
    /// Growth against the previous snapshot of this target, if there is one.
    pub growth: Option<GrowthBrief>,
}

/// `superblock top`
#[derive(Serialize, JsonSchema)]
pub struct TopOut {
    #[serde(flatten)]
    pub source: Source,
    /// hotspot, all or own.
    pub mode: String,
    /// size, dormant, old, files or type:<category>.
    pub rank: String,
    /// The folder ranked inside (`--within`), if any.
    pub within: Option<String>,
    /// Folders that matched before `--limit`.
    pub matched: usize,
    /// Sum of `key` over every match, not just the rows shown.
    pub matched_key_sum: u64,
    pub rows: Vec<Folder>,
}

/// `superblock ls`
#[derive(Serialize, JsonSchema)]
pub struct LsOut {
    #[serde(flatten)]
    pub source: Source,
    /// The folder listed.
    pub folder: Folder,
    /// Number of subfolders (before `--limit`).
    pub matched: usize,
    /// Subfolders, biggest first.
    pub rows: Vec<Folder>,
}

#[derive(Serialize, JsonSchema)]
pub struct CatRow {
    /// Category index (position in `cat[9]`).
    pub cat: usize,
    /// Short key: video, apps, images, archives, audio, documents, code, cache, other.
    pub key: String,
    pub name: String,
    pub bytes: u64,
}

#[derive(Serialize, JsonSchema)]
pub struct AgeRow {
    /// Age bucket index (position in `age[6]`).
    pub bucket: usize,
    /// Short key: week, month, 6_months, year, 1_3_years, over_3_years.
    pub key: String,
    pub name: String,
    pub bytes: u64,
}

/// `superblock show`
#[derive(Serialize, JsonSchema)]
pub struct ShowOut {
    #[serde(flatten)]
    pub source: Source,
    pub folder: Folder,
    /// Share of the scan, 0–100.
    pub share: f64,
    /// Hotspot: holds at least 1/10,000 of the scan and no subfolder holds half of it.
    pub hotspot: bool,
    /// Unchanged folder: nothing inside changed for over a year.
    pub dormant: bool,
    /// Bytes in old files (last modified over a year ago).
    pub old_bytes: u64,
    /// Categories with bytes, biggest first.
    pub types: Vec<CatRow>,
    /// All six age buckets.
    pub ages: Vec<AgeRow>,
    /// Number of subfolders (before `--limit`).
    pub matched: usize,
    /// Biggest subfolders.
    pub rows: Vec<Folder>,
}

#[derive(Serialize, JsonSchema)]
pub struct CatTotal {
    pub cat: usize,
    pub key: String,
    pub name: String,
    pub bytes: u64,
    /// Number of files.
    pub files: u64,
}

#[derive(Serialize, JsonSchema)]
pub struct ExtOut {
    /// Lower-cased text after the last dot; empty for files without one.
    pub ext: String,
    /// Category key.
    pub cat: String,
    pub bytes: u64,
    /// Number of files.
    pub count: u64,
}

/// `superblock types`
#[derive(Serialize, JsonSchema)]
pub struct TypesOut {
    #[serde(flatten)]
    pub source: Source,
    pub scanned: u64,
    /// All nine categories, biggest first.
    pub categories: Vec<CatTotal>,
    /// Number of different extensions.
    pub ext_count: usize,
    /// Number of extension rows before `--limit`.
    pub matched: usize,
    /// Extensions, biggest first.
    pub rows: Vec<ExtOut>,
}

/// `superblock age`
#[derive(Serialize, JsonSchema)]
pub struct AgeOut {
    #[serde(flatten)]
    pub source: Source,
    pub scanned: u64,
    /// Bytes by time since last modified.
    pub ages: Vec<AgeRow>,
    /// Bytes in old files (last modified over a year ago).
    pub old_bytes: u64,
    /// Bytes in unchanged folders (nothing inside changed for over a year), outermost only.
    pub dormant_bytes: u64,
    pub dormant_folders: u64,
    /// Outermost unchanged folders before `--limit`.
    pub matched: usize,
    /// Biggest unchanged folders; `key` is their size.
    pub rows: Vec<Folder>,
}

#[derive(Serialize, JsonSchema, Clone)]
pub struct GrowthRowOut {
    pub path: String,
    /// Size at the previous snapshot (0 if the folder is new).
    pub before: u64,
    /// Size now (0 if the folder is gone).
    pub after: u64,
    /// after − before, bytes (negative when it shrank).
    pub delta: i64,
}

/// `superblock growth`
#[derive(Serialize, JsonSchema)]
pub struct GrowthOut {
    #[serde(flatten)]
    pub source: Source,
    /// When the previous snapshot was taken, Unix seconds. Null when there is none to compare with.
    pub prev_at: Option<i64>,
    pub prev_total: u64,
    pub total: u64,
    /// total − prev_total.
    pub net: i64,
    /// Added: growth summed over folders that grew.
    pub grew: u64,
    /// Freed: shrinkage summed over folders that shrank.
    pub shrank: u64,
    pub new_folders: u64,
    pub gone_folders: u64,
    /// Changed folders before `--limit`.
    pub matched: usize,
    /// Folders that changed by 1 MB or more, biggest change first. A parent is left out when one child explains its change.
    pub rows: Vec<GrowthRowOut>,
    /// The newest snapshots of this target (up to 10), oldest first.
    pub history: Vec<HistoryRow>,
}

#[derive(Serialize, JsonSchema, Clone)]
pub struct HistoryRow {
    /// Unix seconds.
    pub at: i64,
    pub total: u64,
    pub files: u64,
    pub dirs: u64,
}

impl From<&IndexEntry> for HistoryRow {
    fn from(e: &IndexEntry) -> Self {
        HistoryRow { at: e.at, total: e.total, files: e.files, dirs: e.dirs }
    }
}

/// Growth in brief, for `scan` and `report`.
#[derive(Serialize, JsonSchema, Clone)]
pub struct GrowthBrief {
    /// Previous snapshot, Unix seconds.
    pub prev_at: i64,
    pub net: i64,
    pub grew: u64,
    pub shrank: u64,
    /// The biggest changes (up to 5).
    pub rows: Vec<GrowthRowOut>,
}

impl GrowthBrief {
    pub fn of(g: &Growth) -> Option<Self> {
        Some(GrowthBrief {
            prev_at: g.prev_at?,
            net: g.total as i64 - g.prev_total as i64,
            grew: g.grew,
            shrank: g.shrank,
            rows: growth_rows(g, 5),
        })
    }
}

pub fn growth_rows(g: &Growth, limit: usize) -> Vec<GrowthRowOut> {
    g.rows
        .iter()
        .take(limit)
        .map(|r| GrowthRowOut { path: r.path.clone(), before: r.before, after: r.after, delta: r.delta })
        .collect()
}

#[derive(Serialize, JsonSchema)]
pub struct PathSize {
    pub path: String,
    pub size: u64,
}

#[derive(Serialize, JsonSchema)]
pub struct DormantRow {
    pub path: String,
    pub size: u64,
    /// Last change inside, Unix seconds.
    pub newest: i64,
}

#[derive(Serialize, JsonSchema)]
pub struct OldRow {
    pub path: String,
    /// Bytes of old files inside (last modified over a year ago).
    pub old_bytes: u64,
    pub size: u64,
}

#[derive(Serialize, JsonSchema)]
pub struct CatBrief {
    /// Category key: video, apps, images, archives, audio, documents, code, cache, other.
    pub key: String,
    pub bytes: u64,
}

#[derive(Serialize, JsonSchema)]
pub struct ExtBrief {
    pub ext: String,
    pub bytes: u64,
    pub count: u64,
}

/// `superblock report`: the whole picture in one compact document.
#[derive(Serialize, JsonSchema)]
pub struct ReportOut {
    #[serde(flatten)]
    pub source: Source,
    pub roots: Vec<String>,
    pub skip_list: Vec<String>,
    pub disk: Option<Disk>,
    pub scanned: u64,
    pub files: u64,
    pub dirs: u64,
    /// Folders that were not readable.
    pub denied: u64,
    pub cloud_bytes: u64,
    pub dormant_bytes: u64,
    pub old_bytes: u64,
    /// Top 10 hotspots by size.
    pub hotspots: Vec<PathSize>,
    /// Top 10 unchanged folders (nothing inside changed for over a year), outermost only.
    pub dormant: Vec<DormantRow>,
    /// Top 5 folders by bytes of old files.
    pub old: Vec<OldRow>,
    /// Bytes per category, biggest first; empty categories left out.
    pub categories: Vec<CatBrief>,
    /// Top 10 extensions by bytes.
    pub extensions: Vec<ExtBrief>,
    /// Growth since the previous snapshot of this target, if any.
    pub growth: Option<GrowthBrief>,
    /// Plain-language findings computed from the figures above.
    pub notes: Vec<String>,
}

/// `superblock trash`
#[derive(Serialize, JsonSchema)]
pub struct TrashOut {
    pub schema: u32,
    pub path: String,
    /// True only when the folder was moved to the Recycle Bin / Trash (`--confirm`).
    pub moved: bool,
    /// Size from the saved scan (`--from`), if known.
    pub size: Option<u64>,
    pub message: String,
}

/// Printed to stderr on failure with `--json`.
#[derive(Serialize, JsonSchema)]
pub struct ErrorOut {
    pub error: ErrorBody,
}

#[derive(Serialize, JsonSchema)]
pub struct ErrorBody {
    /// bad_arguments, not_found, permission_denied, cancelled, bad_file, newer_format or other.
    pub code: String,
    pub message: String,
}

pub fn ext_cat(ext: &str) -> usize {
    superblock_core::scan::category(ext)
}

pub fn old_bytes(n: &superblock_core::scan::Node) -> u64 {
    n.age[4] + n.age[5]
}

pub fn flags(scan: &Scan, id: u32) -> (bool, bool) {
    let n = &scan.nodes[id as usize];
    let threshold = scan.nodes[0].size / 10_000;
    (id != 0 && is_hotspot(scan, n, threshold), is_dormant(n, now_unix()))
}

// ---------------------------------------------------------------- plain text

const UNITS: [&str; 8] = ["B", "KB", "MB", "GB", "TB", "PB", "EB", "ZB"];

/// Same as the app: binary multiples, at most one decimal, never an exponent. 1536 → "1.5 KB".
pub fn bytes(n: u64) -> String {
    if n == 0 {
        return "0 B".into();
    }
    let mut i = 0;
    let mut v = n as f64;
    while v >= 1024.0 && i < UNITS.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if i == 0 {
        return format!("{n} B");
    }
    let s = format!("{v:.1}");
    let s = s.strip_suffix(".0").unwrap_or(&s);
    format!("{s} {}", UNITS[i])
}

pub fn signed_bytes(n: i64) -> String {
    match n {
        0 => "0 B".into(),
        n if n > 0 => format!("+{}", bytes(n as u64)),
        n => format!("−{}", bytes(n.unsigned_abs())),
    }
}

/// Unix seconds → "3 days ago", like the app.
pub fn ago(unix: i64) -> String {
    if unix <= 0 {
        return "never".into();
    }
    let mut v = (now_unix() - unix) as f64;
    if v < 45.0 {
        return "just now".into();
    }
    for (size, name) in [(60.0, "second"), (60.0, "minute"), (24.0, "hour"), (30.44, "day"), (12.0, "month"), (f64::INFINITY, "year")] {
        if v < size {
            let r = v.floor().max(1.0) as i64;
            return format!("{r} {name}{} ago", if r == 1 { "" } else { "s" });
        }
        v /= size;
    }
    String::new()
}

pub fn pct(part: u64, whole: u64) -> String {
    if whole == 0 {
        return "0%".into();
    }
    let v = part as f64 * 100.0 / whole as f64;
    if v > 0.0 && v < 0.1 {
        return "<0.1%".into();
    }
    let s = if v >= 10.0 { format!("{v:.0}") } else { format!("{v:.1}") };
    format!("{}%", s.strip_suffix(".0").unwrap_or(&s))
}

pub fn int(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// How a column is labelled and drawn on a terminal.
fn column(field: &str, key_label: &str, key_is_bytes: bool) -> (String, Kind) {
    let (label, kind) = match field {
        "name" => ("Name", Kind::Text),
        "path" => ("Folder", Kind::Text),
        "depth" => ("Depth", Kind::Count),
        "size" => ("Size", Kind::Bytes),
        "own_size" => ("Directly inside", Kind::Bytes),
        "files" | "count" => ("Files", Kind::Count),
        "own_files" => ("Files directly inside", Kind::Count),
        "dirs" => ("Folders", Kind::Count),
        "newest" => ("Last change inside", Kind::Ago),
        "denied" => ("Not readable", Kind::Flag),
        "children" => ("Subfolders", Kind::Count),
        "key" => return (key_label.to_string(), if key_is_bytes { Kind::Bytes } else { Kind::Count }),
        "root" => ("Drive", Kind::Text),
        "label" => ("Label", Kind::Text),
        "fs" => ("File system", Kind::Text),
        "kind" => ("Kind", Kind::Text),
        "total" => ("Size", Kind::Bytes),
        "free" => ("Free", Kind::Bytes),
        "ext" => ("Extension", Kind::Text),
        "cat" => ("Category", Kind::Text),
        "bytes" => ("Size", Kind::Bytes),
        "before" => ("Before", Kind::Bytes),
        "after" => ("Now", Kind::Bytes),
        "delta" => ("Change", Kind::Signed),
        "at" => ("Scanned", Kind::Ago),
        "old_bytes" => ("Old files", Kind::Bytes),
        "age" => ("", Kind::Skip),
        other => return (other.to_string(), Kind::Text),
    };
    (label.to_string(), kind)
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Text,
    Count,
    Bytes,
    Signed,
    Ago,
    Flag,
    Skip,
}

fn cell(v: &Value, kind: Kind) -> String {
    match (kind, v) {
        (Kind::Bytes, Value::Number(n)) => bytes(n.as_u64().unwrap_or(0)),
        (Kind::Signed, Value::Number(n)) => signed_bytes(n.as_i64().unwrap_or(0)),
        (Kind::Count, Value::Number(n)) => n.as_u64().map(int).unwrap_or_else(|| n.to_string()),
        (Kind::Ago, Value::Number(n)) => ago(n.as_i64().unwrap_or(0)),
        (Kind::Flag, Value::Bool(b)) => if *b { "yes".into() } else { String::new() },
        (_, Value::String(s)) => s.clone(),
        (_, Value::Null) => String::new(),
        (_, Value::Array(a)) => a.iter().map(|x| cell(x, Kind::Text)).collect::<Vec<_>>().join(" "),
        (_, other) => other.to_string(),
    }
}

/// An aligned table of `rows` (JSON objects) with the given fields as columns.
/// Numbers are right-aligned; the last text column is left as is so long paths don't pad.
pub fn table(rows: &[Value], fields: &[&str], key_label: &str, key_is_bytes: bool) -> String {
    let cols: Vec<(&str, String, Kind)> = fields
        .iter()
        .map(|f| {
            let (l, k) = column(f, key_label, key_is_bytes);
            (*f, l, k)
        })
        .filter(|c| c.2 != Kind::Skip)
        .collect();
    if rows.is_empty() || cols.is_empty() {
        return String::new();
    }
    let cells: Vec<Vec<String>> = rows
        .iter()
        .map(|r| cols.iter().map(|(f, _, k)| r.get(*f).map(|v| cell(v, *k)).unwrap_or_default()).collect())
        .collect();
    let width = |i: usize| cells.iter().map(|r| r[i].chars().count()).chain([cols[i].1.chars().count()]).max().unwrap_or(0);
    let widths: Vec<usize> = (0..cols.len()).map(width).collect();
    let line = |vals: Vec<&str>| {
        let mut s = String::new();
        for (i, v) in vals.iter().enumerate() {
            if i > 0 {
                s.push_str("  ");
            }
            let pad = widths[i].saturating_sub(v.chars().count());
            let right = !matches!(cols[i].2, Kind::Text | Kind::Ago | Kind::Flag);
            if right {
                s.push_str(&" ".repeat(pad));
                s.push_str(v);
            } else if i + 1 == vals.len() {
                s.push_str(v);
            } else {
                s.push_str(v);
                s.push_str(&" ".repeat(pad));
            }
        }
        s.trim_end().to_string()
    };
    let mut out = line(cols.iter().map(|c| c.1.as_str()).collect());
    out.push('\n');
    for r in &cells {
        out.push_str(&line(r.iter().map(String::as_str).collect()));
        out.push('\n');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sizes_read_like_the_app() {
        assert_eq!(bytes(0), "0 B");
        assert_eq!(bytes(1023), "1023 B");
        assert_eq!(bytes(1536), "1.5 KB");
        assert_eq!(bytes(9 << 30), "9 GB");
        assert_eq!(bytes(248_468_000_000), "231.4 GB");
        assert_eq!(signed_bytes(-(1 << 20)), "−1 MB");
        assert_eq!(pct(1, 2000), "<0.1%");
        assert_eq!(pct(92, 100), "92%");
        assert_eq!(int(1_234_567), "1,234,567");
    }
}
