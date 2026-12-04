//! `superblock`: the Superblock scanner on the command line, for scripts and AI agents.
//!
//! Same engine as the desktop app (`superblock-core`), same numbers, no window and no
//! network. Every command prints one JSON document when stdout is not a terminal (or with
//! `--json`) and a plain table otherwise. `docs/cli.md` is the manual.

mod out;
pub mod saved;

use clap::{Args, Parser, Subcommand};
use out::*;
use serde::Serialize;
use serde_json::{json, Value};
use std::ffi::OsString;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering::Relaxed;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use superblock_core::fsys::{self, SEP};
use superblock_core::history;
use superblock_core::query::{self, summary, Query, Summary};
use superblock_core::scan::{self, Progress, Scan, CATS};

pub use out::SCHEMA;
use saved::Header;

pub const EXIT_OTHER: i32 = 1;
pub const EXIT_BAD_ARGUMENTS: i32 = 2;
pub const EXIT_NOT_FOUND: i32 = 3;
pub const EXIT_PERMISSION_DENIED: i32 = 4;
pub const EXIT_CANCELLED: i32 = 5;

/// Why a command failed: a short code for scripts, an exit status, and a sentence for people.
#[derive(Debug)]
pub struct Fail {
    pub code: &'static str,
    pub exit: i32,
    pub message: String,
}

impl Fail {
    pub fn new(code: &'static str, exit: i32, message: impl Into<String>) -> Self {
        Fail { code, exit, message: message.into() }
    }
    pub fn other(message: impl Into<String>) -> Self {
        Fail::new("other", EXIT_OTHER, message)
    }
    pub fn bad_args(message: impl Into<String>) -> Self {
        Fail::new("bad_arguments", EXIT_BAD_ARGUMENTS, message)
    }
    pub fn not_found(message: impl Into<String>) -> Self {
        Fail::new("not_found", EXIT_NOT_FOUND, message)
    }
    pub fn io(path: &str, e: &std::io::Error) -> Self {
        match e.kind() {
            std::io::ErrorKind::NotFound => Fail::not_found(format!("{path} was not found")),
            std::io::ErrorKind::PermissionDenied => {
                Fail::new("permission_denied", EXIT_PERMISSION_DENIED, format!("Permission denied on {path}. Superblock never retries with elevated rights."))
            }
            _ => Fail::other(format!("Could not read {path}: {e}")),
        }
    }
}

/// What the process knows about its surroundings; tests pass their own.
pub struct Env {
    /// The desktop app's data folder (`app.superblock.desktop`), where Growth snapshots live.
    pub data_dir: Option<PathBuf>,
    pub stdout_tty: bool,
    pub stderr_tty: bool,
}

/// Where the desktop app keeps its data on this system, so both share Growth history.
pub fn app_data_dir() -> Option<PathBuf> {
    const ID: &str = "app.superblock.desktop";
    let var = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from);
    if cfg!(windows) {
        var("APPDATA").map(|p| p.join(ID))
    } else if cfg!(target_os = "macos") {
        var("HOME").map(|p| p.join("Library").join("Application Support").join(ID))
    } else {
        var("XDG_DATA_HOME").or_else(|| var("HOME").map(|h| h.join(".local").join("share"))).map(|p| p.join(ID))
    }
}

static ACTIVE: Mutex<Option<Arc<Progress>>> = Mutex::new(None);

/// Asks the running scan to stop. False when nothing is scanning.
pub fn cancel_active() -> bool {
    match ACTIVE.lock().ok().and_then(|g| g.clone()) {
        Some(p) => {
            p.cancel.store(true, Relaxed);
            true
        }
        None => false,
    }
}

// ------------------------------------------------------------------ arguments

#[derive(Parser)]
#[command(
    name = "superblock",
    version,
    about = "Every folder on every drive, ranked biggest to smallest. Prints JSON when piped, tables in a terminal.",
    disable_help_subcommand = true
)]
struct Cli {
    /// Print JSON (the default when stdout is not a terminal)
    #[arg(long, global = true)]
    json: bool,
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// List drives: root, label, kind, size and free space
    Drives(Fmt),
    /// Scan drives or folders and print the summary
    Scan(ScanArgs),
    /// Rank folders: biggest, not changed in a year, old files, most files, or one type
    Top(TopArgs),
    /// List one level of a folder, biggest first
    Ls(PathArgs),
    /// One folder: totals, types, ages, last change and biggest subfolders
    Show(PathArgs),
    /// File types: categories and the biggest extensions
    Types(ListArgs),
    /// Ages: how much was last changed when, folders not changed in a year, old files
    Age(ListArgs),
    /// What changed since the previous scan of this target
    Growth(ListArgs),
    /// One compact overview of everything above, for an AI agent
    Report(ReportArgs),
    /// Move a folder to the Recycle Bin / Trash (dry run without --confirm)
    Trash(TrashArgs),
    /// Print the JSON Schema of every output
    Schema,
}

/// Where the data comes from: a target scanned now, or a saved scan.
#[derive(Args, Clone)]
struct Src {
    /// A drive (C:, /), a folder, or `all`
    target: Option<String>,
    /// Answer from a scan saved with `scan --save` instead of scanning
    #[arg(long, value_name = "FILE")]
    from: Option<PathBuf>,
    /// A folder the scan must not read (repeatable)
    #[arg(long, value_name = "PATH")]
    skip: Vec<String>,
    /// Print scan progress to stderr as NDJSON
    #[arg(long)]
    progress: bool,
}

#[derive(Args, Clone)]
struct Fmt {
    /// How many rows to print (0 = as many as there are)
    #[arg(long, default_value_t = 20)]
    limit: usize,
    /// Only these columns, e.g. name,path,size
    #[arg(long, value_delimiter = ',', value_name = "LIST")]
    fields: Option<Vec<String>>,
}

impl Fmt {
    fn limit(&self) -> usize {
        if self.limit == 0 { 5_000 } else { self.limit }
    }
}

#[derive(Args)]
struct ScanArgs {
    /// Drives or folders to scan (several, or `all`, scan them as one)
    #[arg(required = true)]
    targets: Vec<String>,
    /// A folder the scan must not read (repeatable)
    #[arg(long, value_name = "PATH")]
    skip: Vec<String>,
    /// Write the scan to this file so later commands can use --from
    #[arg(long, value_name = "FILE")]
    save: Option<PathBuf>,
    /// Do not add a Growth snapshot to the app's history
    #[arg(long)]
    no_history: bool,
    /// Print scan progress to stderr as NDJSON
    #[arg(long)]
    progress: bool,
}

#[derive(Args)]
struct TopArgs {
    #[command(flatten)]
    src: Src,
    #[command(flatten)]
    fmt: Fmt,
    /// hotspot (where the space is), all (every folder) or own (files directly inside).
    /// Default: hotspot for --rank size, all otherwise
    #[arg(long)]
    mode: Option<String>,
    /// size, dormant (not changed in a year), old (old files), files, or type:<video|apps|images|archives|audio|documents|code|cache|other>
    #[arg(long, default_value = "size")]
    rank: String,
    /// Only folders inside this one
    #[arg(long, value_name = "PATH")]
    within: Option<String>,
    /// Only folders at most this many levels below the target (or --within)
    #[arg(long, value_name = "N")]
    depth: Option<u16>,
    /// Drop folders smaller than this, e.g. 500MB or 1GB (binary units)
    #[arg(long, value_name = "SIZE")]
    min_size: Option<String>,
    /// Only folders whose name contains this text
    #[arg(long, value_name = "TEXT")]
    search: Option<String>,
}

#[derive(Args)]
struct PathArgs {
    /// The folder (scanned now, or found in the saved scan with --from)
    path: String,
    /// Answer from a saved scan
    #[arg(long, value_name = "FILE")]
    from: Option<PathBuf>,
    #[arg(long, value_name = "PATH")]
    skip: Vec<String>,
    #[arg(long)]
    progress: bool,
    #[command(flatten)]
    fmt: Fmt,
}

#[derive(Args)]
struct ListArgs {
    #[command(flatten)]
    src: Src,
    #[command(flatten)]
    fmt: Fmt,
}

#[derive(Args)]
struct ReportArgs {
    #[command(flatten)]
    src: Src,
}

#[derive(Args)]
struct TrashArgs {
    /// The folder or file to move to the Recycle Bin / Trash
    path: String,
    /// Actually move it. Without this, only says what would move
    #[arg(long)]
    confirm: bool,
    /// A saved scan, only used to report the size
    #[arg(long, value_name = "FILE")]
    from: Option<PathBuf>,
}

// ------------------------------------------------------------------ entry point

/// Runs one command line. Returns the process exit code; JSON or text goes to `out`,
/// errors and progress to `err`.
pub fn run<I, T>(args: I, env: &Env, out: &mut dyn Write, err: &mut dyn Write) -> i32
where
    I: IntoIterator<Item = T>,
    T: Into<OsString>,
{
    let args: Vec<OsString> = args.into_iter().map(Into::into).collect();
    let json_flag = args.iter().any(|a| a == "--json");
    let cli = match Cli::try_parse_from(&args) {
        Ok(c) => c,
        Err(e) => {
            use clap::error::ErrorKind::{DisplayHelp, DisplayVersion};
            if matches!(e.kind(), DisplayHelp | DisplayVersion) {
                let _ = write!(out, "{}", e.render());
                return 0;
            }
            let msg = e.render().to_string();
            return report_failure(&Fail::bad_args(msg.trim()), json_flag || !env.stdout_tty, err);
        }
    };
    let json = cli.json || !env.stdout_tty;
    match dispatch(cli.cmd, env, json) {
        Ok(text) => {
            let _ = out.write_all(text.as_bytes());
            0
        }
        Err(f) => report_failure(&f, json, err),
    }
}

fn report_failure(f: &Fail, json: bool, err: &mut dyn Write) -> i32 {
    if json {
        let body = ErrorOut { error: ErrorBody { code: f.code.to_string(), message: f.message.clone() } };
        let _ = writeln!(err, "{}", serde_json::to_string(&body).unwrap_or_default());
    } else {
        let _ = writeln!(err, "superblock: {}", f.message);
    }
    f.exit
}

fn dispatch(cmd: Cmd, env: &Env, json: bool) -> Result<String, Fail> {
    match cmd {
        Cmd::Drives(f) => drives(&f, json),
        Cmd::Scan(a) => scan_cmd(&a, env, json),
        Cmd::Top(a) => top(&a, env, json),
        Cmd::Ls(a) => ls(&a, env, json),
        Cmd::Show(a) => show(&a, env, json),
        Cmd::Types(a) => types(&a, env, json),
        Cmd::Age(a) => age(&a, env, json),
        Cmd::Growth(a) => growth(&a, env, json),
        Cmd::Report(a) => report(&a.src, env, json),
        Cmd::Trash(a) => trash_cmd(&a, env, json),
        Cmd::Schema => Ok(format!("{}\n", serde_json::to_string(&schema_doc()).unwrap_or_default())),
    }
}

// ------------------------------------------------------------------ getting a scan

struct Data {
    scan: Scan,
    header: Header,
    sm: Summary,
    from: Option<String>,
}

impl Data {
    fn source(&self) -> Source {
        Source { schema: SCHEMA, root: self.scan.root.clone(), scanned_at: self.scan.scanned_at, from: self.from.clone() }
    }
    fn disk(&self) -> Option<Disk> {
        Disk::new(self.header.disk_total, self.header.disk_free, self.sm.total)
    }
}

fn fix_sep(p: &str) -> String {
    if cfg!(windows) { p.replace('/', "\\") } else { p.to_string() }
}

/// Absolute, with no trailing separator (except for a root), so the same folder always
/// has the same history key.
fn tidy(p: &str) -> String {
    let p = fix_sep(p);
    let t = p.trim_end_matches(SEP);
    if t.is_empty() || (cfg!(windows) && t.ends_with(':')) { p } else { t.to_string() }
}

fn absolute(p: &str) -> String {
    let abs = std::path::absolute(p).map(|a| a.to_string_lossy().into_owned()).unwrap_or_else(|_| p.to_string());
    tidy(&abs)
}

/// A real, existing folder as the scanner wants it (no `\\?\` prefix on Windows).
fn existing_dir(p: &str) -> Result<String, Fail> {
    let canon = std::fs::canonicalize(p).map_err(|e| Fail::io(p, &e))?;
    let s = canon.to_string_lossy().into_owned();
    let s = s.strip_prefix(r"\\?\").filter(|r| r.as_bytes().get(1) == Some(&b':')).unwrap_or(&s).to_string();
    if !canon.is_dir() {
        return Err(Fail::bad_args(format!("{p} is a file, not a folder or drive")));
    }
    std::fs::read_dir(&canon).map_err(|e| Fail::io(p, &e))?;
    Ok(tidy(&s))
}

fn resolve_targets(targets: &[String]) -> Result<Vec<String>, Fail> {
    let drives = fsys::list_drives();
    let mut roots: Vec<String> = Vec::new();
    for t in targets {
        if t.eq_ignore_ascii_case("all") {
            if targets.len() > 1 {
                return Err(Fail::bad_args("`all` cannot be combined with other targets"));
            }
            roots = drives.iter().filter(|d| d.kind != "optical").map(|d| d.root.clone()).collect();
            if roots.is_empty() {
                return Err(Fail::other("No drives were found to scan"));
            }
            break;
        }
        let key = fsys::norm_key(&fix_sep(t));
        let root = match drives.iter().find(|d| fsys::norm_key(&d.root) == key) {
            Some(d) => {
                std::fs::read_dir(&d.root).map_err(|e| Fail::io(&d.root, &e))?;
                d.root.clone()
            }
            None => existing_dir(t)?,
        };
        if !roots.iter().any(|r| fsys::norm_key(r) == fsys::norm_key(&root)) {
            roots.push(root);
        }
    }
    Ok(roots)
}

fn do_scan(roots: &[String], skip: &[String], progress: bool) -> Result<Scan, Fail> {
    let p = Arc::new(Progress::new());
    if let Ok(mut g) = ACTIVE.lock() {
        *g = Some(p.clone());
    }
    let started = std::time::Instant::now();
    let done = std::sync::atomic::AtomicBool::new(false);
    let scan = std::thread::scope(|s| {
        if progress {
            let (p, done) = (&p, &done);
            s.spawn(move || {
                let mut ticks = 0u32;
                while !done.load(Relaxed) {
                    std::thread::sleep(Duration::from_millis(50));
                    ticks += 1;
                    if ticks % 5 == 0 && !done.load(Relaxed) {
                        let line = json!({"files": p.files.load(Relaxed), "bytes": p.bytes.load(Relaxed), "elapsed_ms": started.elapsed().as_millis() as u64});
                        eprintln!("{line}");
                    }
                }
            });
        }
        let scan = scan::run(roots, skip, &p);
        done.store(true, Relaxed);
        scan
    });
    let cancelled = p.cancel.load(Relaxed);
    if let Ok(mut g) = ACTIVE.lock() {
        *g = None;
    }
    if cancelled {
        return Err(Fail::new("cancelled", EXIT_CANCELLED, "Scan cancelled"));
    }
    Ok(scan)
}

fn live(targets: &[String], skip: &[String], progress: bool) -> Result<Data, Fail> {
    let roots = resolve_targets(targets)?;
    let skip: Vec<String> = skip.iter().map(|s| absolute(s)).collect();
    let scan = do_scan(&roots, &skip, progress)?;
    let sm = summary(&scan);
    let header = Header {
        format: saved::FORMAT,
        superblock: env!("CARGO_PKG_VERSION").to_string(),
        scanned_at: scan.scanned_at,
        duration_ms: scan.duration_ms,
        root: scan.root.clone(),
        roots: scan.roots.clone(),
        skip_list: scan.excluded.clone(),
        disk_total: sm.disk_total,
        disk_free: sm.disk_free,
        folders: scan.nodes.len() as u64,
    };
    Ok(Data { scan, header, sm, from: None })
}

fn from_file(path: &Path) -> Result<Data, Fail> {
    let (header, scan) = saved::load(path)?;
    let mut sm = summary(&scan);
    sm.disk_total = header.disk_total;
    sm.disk_free = header.disk_free;
    let from = std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf()).to_string_lossy().into_owned();
    Ok(Data { scan, header, sm, from: Some(from) })
}

fn load(src: &Src) -> Result<Data, Fail> {
    match (&src.from, &src.target) {
        (Some(_), Some(_)) => Err(Fail::bad_args("Give either a target or --from <file>, not both")),
        (Some(f), None) => from_file(f),
        (None, Some(t)) => live(std::slice::from_ref(t), &src.skip, src.progress),
        (None, None) => Err(Fail::bad_args("Give a target (a drive, a folder or `all`) or --from <file>")),
    }
}

/// The folder `path` inside a scan, or None.
fn find_node(scan: &Scan, path: &str) -> Option<u32> {
    let want = fsys::norm_key(&fix_sep(path));
    if scan.is_multi() && want.eq_ignore_ascii_case("all drives") {
        return Some(0);
    }
    // What is left of `want` after the prefix `pre`, if `pre` ends at a folder boundary.
    let rest_after = |pre: &str| -> Option<String> {
        if want == pre {
            return Some(String::new());
        }
        let rest = want.strip_prefix(pre)?;
        (pre.is_empty() || rest.starts_with(SEP)).then(|| rest.trim_start_matches(SEP).to_string())
    };
    let starts: Vec<u32> = if scan.is_multi() { scan.nodes[0].children.clone() } else { vec![0] };
    let (mut cur, mut rest) = starts.into_iter().find_map(|c| rest_after(&fsys::norm_key(&scan.path_of(c))).map(|r| (c, r)))?;
    while !rest.is_empty() {
        let comp = rest.split(SEP).next().unwrap_or("").to_string();
        let tail = rest[comp.len()..].trim_start_matches(SEP).to_string();
        cur = *scan.nodes[cur as usize]
            .children
            .iter()
            .find(|&&c| !scan.nodes[c as usize].removed && fsys::norm_key(&scan.nodes[c as usize].name) == comp)?;
        rest = tail;
    }
    Some(cur)
}

fn data_for_path(a: &PathArgs) -> Result<(Data, u32), Fail> {
    match &a.from {
        Some(f) => {
            let d = from_file(f)?;
            // The scan stored canonical paths (macOS /private/var, Windows long names), so if
            // the path as typed isn't there, try its canonical form. Exact text comes first so
            // a saved scan still answers for a drive that is no longer plugged in.
            let id = find_node(&d.scan, &a.path)
                .or_else(|| existing_dir(&a.path).ok().and_then(|c| find_node(&d.scan, &c)))
                .ok_or_else(|| Fail::not_found(format!("{} is not in the saved scan", a.path)))?;
            Ok((d, id))
        }
        None => Ok((live(std::slice::from_ref(&a.path), &a.skip, a.progress)?, 0)),
    }
}

fn parse_size(s: &str) -> Result<u64, Fail> {
    let bad = || Fail::bad_args(format!("`{s}` is not a size. Use a number with a unit, like 500MB or 1.5GB"));
    let t = s.trim();
    let split = t.find(|c: char| !(c.is_ascii_digit() || c == '.')).unwrap_or(t.len());
    let (num, unit) = t.split_at(split);
    let n: f64 = num.parse().map_err(|_| bad())?;
    let mult: u64 = match unit.trim().to_ascii_lowercase().trim_end_matches('b').trim_end_matches('i') {
        "" => 1,
        "k" => 1 << 10,
        "m" => 1 << 20,
        "g" => 1 << 30,
        "t" => 1 << 40,
        "p" => 1 << 50,
        _ => return Err(bad()),
    };
    Ok((n * mult as f64) as u64)
}

// ------------------------------------------------------------------ output helpers

fn json_line<T: Serialize>(v: &T) -> Result<Value, Fail> {
    serde_json::to_value(v).map_err(|e| Fail::other(e.to_string()))
}

/// `--fields`: keep only these keys in every row, and refuse a name no row has.
fn apply_fields(val: &mut Value, fields: &[String]) -> Result<(), Fail> {
    let key = ["rows", "drives"].into_iter().find(|k| val.get(k).is_some_and(Value::is_array));
    let Some(rows) = key.and_then(|k| val.get_mut(k)).and_then(Value::as_array_mut) else { return Ok(()) };
    if let Some(first) = rows.first().and_then(Value::as_object) {
        for f in fields {
            if !first.contains_key(f) {
                let all: Vec<&String> = first.keys().collect();
                return Err(Fail::bad_args(format!("Unknown field `{f}`. Available: {}", all.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(", "))));
            }
        }
    }
    for r in rows {
        if let Some(o) = r.as_object_mut() {
            o.retain(|k, _| fields.contains(k));
            let mut sorted = serde_json::Map::new();
            for f in fields {
                if let Some(v) = o.remove(f) {
                    sorted.insert(f.clone(), v);
                }
            }
            *o = sorted;
        }
    }
    Ok(())
}

/// JSON (compact, one line) or the human text, after applying `--fields`.
fn render<T: Serialize>(json: bool, fmt: Option<&Fmt>, v: &T, human: impl FnOnce(&Value, Option<&[String]>) -> String) -> Result<String, Fail> {
    let mut val = json_line(v)?;
    let fields = fmt.and_then(|f| f.fields.as_deref());
    if let Some(f) = fields {
        apply_fields(&mut val, f)?;
    }
    if json {
        Ok(format!("{}\n", serde_json::to_string(&val).map_err(|e| Fail::other(e.to_string()))?))
    } else {
        Ok(human(&val, fields))
    }
}

fn rows_of(val: &Value, key: &str) -> Vec<Value> {
    val.get(key).and_then(Value::as_array).cloned().unwrap_or_default()
}

fn field_list<'a>(fields: Option<&'a [String]>, default: &[&'a str]) -> Vec<&'a str> {
    match fields {
        Some(f) => f.iter().map(String::as_str).collect(),
        None => default.to_vec(),
    }
}

fn what(root: &str) -> String {
    root.to_string()
}

fn shown(rows: usize, matched: usize) -> String {
    if matched > rows { format!("Showing {} of {}.\n", int(rows as u64), int(matched as u64)) } else { String::new() }
}

// ------------------------------------------------------------------ commands

fn drives(f: &Fmt, json: bool) -> Result<String, Fail> {
    let rows: Vec<DriveRow> = fsys::list_drives()
        .into_iter()
        .map(|d| DriveRow { root: d.root, label: d.label, fs: d.fs, kind: d.kind.to_string(), total: d.total, free: d.free })
        .collect();
    let o = DrivesOut { schema: SCHEMA, drives: rows };
    render(json, Some(f), &o, |v, fields| {
        let t = table(&rows_of(v, "drives"), &field_list(fields, &["root", "label", "fs", "kind", "total", "free"]), "", true);
        if t.is_empty() { "No drives found.\n".into() } else { t }
    })
}

fn scan_cmd(a: &ScanArgs, env: &Env, json: bool) -> Result<String, Fail> {
    let d = live(&a.targets, &a.skip, a.progress)?;
    if let Some(path) = &a.save {
        saved::save(path, &d.header, &d.scan)?;
    }
    let (g, history_saved) = match (&env.data_dir, a.no_history) {
        (Some(base), false) => (history::record(base, &d.scan), true),
        (Some(base), true) => (history::compare(base, &d.scan), false),
        (None, _) => (empty_growth(&d.scan), false),
    };
    let sm = &d.sm;
    let o = ScanOut {
        source: d.source(),
        roots: d.scan.roots.clone(),
        skip_list: d.scan.excluded.clone(),
        duration_ms: d.scan.duration_ms,
        scanned: sm.total,
        files: sm.files,
        dirs: sm.dirs,
        denied: sm.denied,
        cloud_files: sm.cloud_files,
        cloud_bytes: sm.cloud_bytes,
        disk: d.disk(),
        dormant_bytes: sm.dormant_bytes,
        dormant_folders: sm.dormant_folders,
        old_bytes: old_bytes(&d.scan.nodes[0]),
        hotspots: sm.hotspots,
        empty_folders: sm.empty_folders,
        saved: a.save.as_ref().map(|p| std::path::absolute(p).unwrap_or_else(|_| p.clone()).to_string_lossy().into_owned()),
        history_saved,
        growth: GrowthBrief::of(&g),
    };
    render(json, None, &o, |_, _| {
        let mut s = format!("Scanned {} in {:.1} s\n", what(&o.source.root), o.duration_ms as f64 / 1000.0);
        s += &format!("{} in {} files and {} folders\n", bytes(o.scanned), int(o.files), int(o.dirs));
        if let Some(disk) = &o.disk {
            s += &format!(
                "Drive: {} used of {} ({} full), {} free; {} not visible to the scan\n",
                bytes(disk.used),
                bytes(disk.total),
                pct(disk.used, disk.total),
                bytes(disk.free),
                bytes(disk.not_visible)
            );
        }
        s += &format!("Not changed in a year: {} in {} folders\n", bytes(o.dormant_bytes), int(o.dormant_folders));
        s += &format!("Old files (last changed over a year ago): {}\n", bytes(o.old_bytes));
        s += &format!("Where the space is: {} hotspots\n", int(o.hotspots));
        if o.denied > 0 {
            s += &format!("{} folders could not be read\n", int(o.denied));
        }
        if o.cloud_files > 0 {
            s += &format!("{} cloud-only files ({}) use no space here and are not counted\n", int(o.cloud_files), bytes(o.cloud_bytes));
        }
        if let Some(g) = &o.growth {
            s += &format!("Since the scan {}: {} ({} added, {} freed)\n", ago(g.prev_at), signed_bytes(g.net), bytes(g.grew), bytes(g.shrank));
        }
        if let Some(p) = &o.saved {
            s += &format!("Saved to {p}. Query it with --from.\n");
        }
        if !o.history_saved {
            s += "Growth history was not updated.\n";
        }
        s
    })
}

fn empty_growth(scan: &Scan) -> history::Growth {
    history::Growth {
        prev_at: None,
        prev_total: 0,
        total: scan.nodes[0].size,
        grew: 0,
        shrank: 0,
        new_folders: 0,
        gone_folders: 0,
        rows: Vec::new(),
        history: Vec::new(),
    }
}

fn growth_of(d: &Data, env: &Env) -> history::Growth {
    match &env.data_dir {
        Some(base) => history::compare(base, &d.scan),
        None => empty_growth(&d.scan),
    }
}

fn cat_index(name: &str) -> Option<usize> {
    let n = name.to_ascii_lowercase();
    CAT_KEYS.iter().position(|k| *k == n).or_else(|| CAT_NAMES.iter().position(|k| k.to_ascii_lowercase() == n))
}

fn top(a: &TopArgs, env: &Env, json: bool) -> Result<String, Fail> {
    let _ = env;
    let d = load(&a.src)?;
    let (sort, cat, label, is_bytes) = match a.rank.as_str() {
        "size" => ("size", None, "Size".to_string(), true),
        "dormant" => ("dormant", None, "Size".to_string(), true),
        "old" => ("cold", None, "Old files".to_string(), true),
        "files" => ("files", None, "Files".to_string(), false),
        r => match r.strip_prefix("type:").and_then(cat_index) {
            Some(c) => ("cat", Some(c), CAT_NAMES[c].to_string(), true),
            None => return Err(Fail::bad_args(format!("Unknown --rank `{r}`. Use size, dormant, old, files or type:<{}>", CAT_KEYS.join("|")))),
        },
    };
    let mode = a.mode.clone().unwrap_or_else(|| if sort == "size" { "hotspot" } else { "all" }.to_string());
    let mode_q = match mode.as_str() {
        "hotspot" => "hotspot",
        "all" => "total",
        "own" => "own",
        m => return Err(Fail::bad_args(format!("Unknown --mode `{m}`. Use hotspot, all or own"))),
    };
    let within = match &a.within {
        Some(p) => Some(find_node(&d.scan, p).ok_or_else(|| Fail::not_found(format!("{p} is not in the scan")))?),
        None => None,
    };
    let q = Query {
        mode: mode_q.to_string(),
        sort: sort.to_string(),
        cat,
        min_depth: None,
        max_depth: a.depth,
        search: a.search.clone(),
        within,
        limit: Some(a.fmt.limit()),
        min_size: a.min_size.as_deref().map(parse_size).transpose()?,
    };
    let r = query::top_folders(&d.scan, &q);
    let o = TopOut {
        source: d.source(),
        mode,
        rank: a.rank.clone(),
        within: within.map(|w| d.scan.path_of(w)),
        matched: r.matched,
        matched_key_sum: r.matched_key_sum,
        rows: r.rows.iter().map(|x| Folder::of(&d.scan, x.id, x.key)).collect(),
    };
    render(json, Some(&a.fmt), &o, |v, fields| {
        let rows = rows_of(v, "rows");
        if rows.is_empty() {
            return "No folders match.\n".into();
        }
        let mut s = format!("{} on {}, ranked by {}\n\n", mode_title(&o.mode), what(&o.source.root), label.to_lowercase());
        s += &table(&rows, &field_list(fields, &["key", "newest", "path"]), &label, is_bytes);
        s += &format!("\n{}", shown(rows.len(), o.matched));
        s
    })
}

fn mode_title(mode: &str) -> &'static str {
    match mode {
        "hotspot" => "Where the space is",
        "own" => "Folders by the files directly inside them",
        _ => "Folders",
    }
}

fn ls(a: &PathArgs, env: &Env, json: bool) -> Result<String, Fail> {
    let _ = env;
    let (d, id) = data_for_path(a)?;
    let n = &d.scan.nodes[id as usize];
    let kids: Vec<u32> = n.children.iter().copied().filter(|&c| !d.scan.nodes[c as usize].removed).collect();
    let o = LsOut {
        source: d.source(),
        folder: Folder::of(&d.scan, id, n.size),
        matched: kids.len(),
        rows: kids.iter().take(a.fmt.limit()).map(|&c| Folder::of(&d.scan, c, d.scan.nodes[c as usize].size)).collect(),
    };
    render(json, Some(&a.fmt), &o, |v, fields| {
        let rows = rows_of(v, "rows");
        let mut s = format!("{}: {} in {} files\n\n", o.folder.path, bytes(o.folder.size), int(o.folder.files));
        if rows.is_empty() {
            return s + "No subfolders.\n";
        }
        s += &table(&rows, &field_list(fields, &["size", "files", "newest", "path"]), "Size", true);
        s += &format!("\n{}", shown(rows.len(), o.matched));
        s
    })
}

fn cat_rows(cat: &[u64; CATS]) -> Vec<CatRow> {
    let mut v: Vec<CatRow> = (0..CATS).filter(|&i| cat[i] > 0).map(|i| CatRow { cat: i, key: CAT_KEYS[i].into(), name: CAT_NAMES[i].into(), bytes: cat[i] }).collect();
    v.sort_by(|a, b| b.bytes.cmp(&a.bytes).then(a.cat.cmp(&b.cat)));
    v
}

fn age_rows(age: &[u64; scan::AGES]) -> Vec<AgeRow> {
    (0..scan::AGES).map(|i| AgeRow { bucket: i, key: AGE_KEYS[i].into(), name: AGE_NAMES[i].into(), bytes: age[i] }).collect()
}

fn show(a: &PathArgs, env: &Env, json: bool) -> Result<String, Fail> {
    let _ = env;
    let (d, id) = data_for_path(a)?;
    let n = &d.scan.nodes[id as usize];
    let root = d.scan.nodes[0].size;
    let (hotspot, dormant) = flags(&d.scan, id);
    let kids: Vec<u32> = n.children.iter().copied().filter(|&c| !d.scan.nodes[c as usize].removed).collect();
    let o = ShowOut {
        source: d.source(),
        folder: Folder::of(&d.scan, id, n.size),
        share: if root == 0 { 0.0 } else { (n.size as f64 * 1000.0 / root as f64).round() / 10.0 },
        hotspot,
        dormant,
        old_bytes: old_bytes(n),
        types: cat_rows(&n.cat),
        ages: age_rows(&n.age),
        matched: kids.len(),
        rows: kids.iter().take(a.fmt.limit()).map(|&c| Folder::of(&d.scan, c, d.scan.nodes[c as usize].size)).collect(),
    };
    render(json, Some(&a.fmt), &o, |v, fields| {
        let f = &o.folder;
        let mut s = format!("{}\n{} in {} files and {} folders ({} of the scan)\n", f.path, bytes(f.size), int(f.files), int(f.dirs), pct(f.size, root));
        s += &format!("Directly inside: {} in {} files\nLast change inside: {}\n", bytes(f.own_size), int(f.own_files as u64), ago(f.newest));
        if o.dormant {
            s += "Not changed in a year.\n";
        }
        if o.hotspot {
            s += "A hotspot: no single subfolder holds half of it.\n";
        }
        if f.denied {
            s += "Not readable: the scan was refused access to this folder.\n";
        }
        s += &format!("Old files (last changed over a year ago): {}\n\nBy type\n", bytes(o.old_bytes));
        for t in &o.types {
            s += &format!("  {:<20} {:>10}  {}\n", t.name, bytes(t.bytes), pct(t.bytes, f.size));
        }
        s += "\nBy last change\n";
        for t in &o.ages {
            s += &format!("  {:<20} {:>10}  {}\n", t.name, bytes(t.bytes), pct(t.bytes, f.size));
        }
        let rows = rows_of(v, "rows");
        if !rows.is_empty() {
            s += "\nBiggest subfolders\n";
            s += &table(&rows, &field_list(fields, &["size", "files", "newest", "path"]), "Size", true);
            s += &shown(rows.len(), o.matched);
        }
        s
    })
}

fn sorted_exts(scan: &Scan) -> Vec<ExtOut> {
    let mut v: Vec<ExtOut> = scan
        .exts
        .iter()
        .map(|(e, s)| ExtOut { ext: e.clone(), cat: CAT_KEYS[ext_cat(e)].to_string(), bytes: s.bytes, count: s.count })
        .collect();
    v.sort_by(|a, b| b.bytes.cmp(&a.bytes).then_with(|| a.ext.cmp(&b.ext)));
    v
}

fn types(a: &ListArgs, env: &Env, json: bool) -> Result<String, Fail> {
    let _ = env;
    let d = load(&a.src)?;
    let all = sorted_exts(&d.scan);
    let root = &d.scan.nodes[0];
    let mut cats: Vec<CatTotal> = (0..CATS)
        .map(|i| CatTotal { cat: i, key: CAT_KEYS[i].into(), name: CAT_NAMES[i].into(), bytes: root.cat[i], files: d.sm.cat_files[i] })
        .collect();
    cats.sort_by(|a, b| b.bytes.cmp(&a.bytes).then(a.cat.cmp(&b.cat)));
    let o = TypesOut {
        source: d.source(),
        scanned: d.sm.total,
        categories: cats,
        ext_count: all.len(),
        matched: all.len(),
        rows: all.into_iter().take(a.fmt.limit()).collect(),
    };
    render(json, Some(&a.fmt), &o, |v, fields| {
        let mut s = format!("File types on {} ({})\n\n", what(&o.source.root), bytes(o.scanned));
        for c in &o.categories {
            s += &format!("  {:<20} {:>10}  {:>6}  {} files\n", c.name, bytes(c.bytes), pct(c.bytes, o.scanned), int(c.files));
        }
        let rows = rows_of(v, "rows");
        if !rows.is_empty() {
            s += "\nBiggest extensions\n";
            s += &table(&rows, &field_list(fields, &["bytes", "count", "ext", "cat"]), "Size", true);
            s += &shown(rows.len(), o.matched);
        }
        s
    })
}

fn age(a: &ListArgs, env: &Env, json: bool) -> Result<String, Fail> {
    let _ = env;
    let d = load(&a.src)?;
    let q = Query {
        mode: "total".into(),
        sort: "dormant".into(),
        cat: None,
        min_depth: None,
        max_depth: None,
        search: None,
        within: None,
        limit: Some(a.fmt.limit()),
        min_size: None,
    };
    let r = query::top_folders(&d.scan, &q);
    let root = &d.scan.nodes[0];
    let o = AgeOut {
        source: d.source(),
        scanned: d.sm.total,
        ages: age_rows(&root.age),
        old_bytes: old_bytes(root),
        dormant_bytes: d.sm.dormant_bytes,
        dormant_folders: d.sm.dormant_folders,
        matched: r.matched,
        rows: r.rows.iter().map(|x| Folder::of(&d.scan, x.id, x.key)).collect(),
    };
    render(json, Some(&a.fmt), &o, |v, fields| {
        let mut s = format!("When files on {} were last changed ({})\n\n", what(&o.source.root), bytes(o.scanned));
        for t in &o.ages {
            s += &format!("  {:<14} {:>10}  {}\n", t.name, bytes(t.bytes), pct(t.bytes, o.scanned));
        }
        s += &format!("\nOld files (last changed over a year ago): {}\n", bytes(o.old_bytes));
        s += &format!("Not changed in a year: {} in {} folders\n", bytes(o.dormant_bytes), int(o.dormant_folders));
        let rows = rows_of(v, "rows");
        if !rows.is_empty() {
            s += "\nBiggest folders not changed in a year\n";
            s += &table(&rows, &field_list(fields, &["key", "newest", "path"]), "Size", true);
            s += &shown(rows.len(), o.matched);
        }
        s
    })
}

fn growth(a: &ListArgs, env: &Env, json: bool) -> Result<String, Fail> {
    let d = load(&a.src)?;
    let g = growth_of(&d, env);
    let hist: Vec<HistoryRow> = g.history.iter().rev().take(10).rev().map(HistoryRow::from).collect();
    let o = GrowthOut {
        source: d.source(),
        prev_at: g.prev_at,
        prev_total: g.prev_total,
        total: g.total,
        net: if g.prev_at.is_some() { g.total as i64 - g.prev_total as i64 } else { 0 },
        grew: g.grew,
        shrank: g.shrank,
        new_folders: g.new_folders,
        gone_folders: g.gone_folders,
        matched: g.rows.len(),
        rows: growth_rows(&g, a.fmt.limit()),
        history: hist,
    };
    render(json, Some(&a.fmt), &o, |v, fields| {
        let Some(prev) = o.prev_at else {
            return format!("No earlier scan of {} to compare with. Scan it again later (`superblock scan`, or in the app) to see what changed.\n", what(&o.source.root));
        };
        let mut s = format!(
            "{} since the scan {}: {} before, {} now ({} added, {} freed)\n",
            signed_bytes(o.net),
            ago(prev),
            bytes(o.prev_total),
            bytes(o.total),
            bytes(o.grew),
            bytes(o.shrank)
        );
        s += &format!("{} new folders, {} gone\n", int(o.new_folders), int(o.gone_folders));
        let rows = rows_of(v, "rows");
        if !rows.is_empty() {
            s += "\nBiggest changes (folders that changed by 1 MB or more)\n";
            s += &table(&rows, &field_list(fields, &["delta", "after", "path"]), "", true);
            s += &shown(rows.len(), o.matched);
        }
        s
    })
}

fn report(src: &Src, env: &Env, json: bool) -> Result<String, Fail> {
    let d = load(src)?;
    let (sm, scan) = (&d.sm, &d.scan);
    let root = &scan.nodes[0];
    let ask = |mode: &str, sort: &str, limit: usize| {
        query::top_folders(
            scan,
            &Query { mode: mode.into(), sort: sort.into(), cat: None, min_depth: None, max_depth: None, search: None, within: None, limit: Some(limit), min_size: None },
        )
    };
    let hotspots: Vec<PathSize> = ask("hotspot", "size", 10).rows.into_iter().map(|r| PathSize { path: r.path, size: r.size }).collect();
    let dormant: Vec<DormantRow> = ask("total", "dormant", 10).rows.into_iter().map(|r| DormantRow { path: r.path, size: r.size, newest: r.newest }).collect();
    let old: Vec<OldRow> = ask("total", "cold", 5).rows.into_iter().map(|r| OldRow { path: r.path, old_bytes: r.key, size: r.size }).collect();
    let categories: Vec<CatBrief> = cat_rows(&root.cat).into_iter().map(|c| CatBrief { key: c.key, bytes: c.bytes }).collect();
    let extensions: Vec<ExtBrief> = sorted_exts(scan).into_iter().take(10).map(|e| ExtBrief { ext: e.ext, bytes: e.bytes, count: e.count }).collect();
    let g = growth_of(&d, env);
    let mut o = ReportOut {
        source: d.source(),
        roots: scan.roots.clone(),
        skip_list: scan.excluded.clone(),
        disk: d.disk(),
        scanned: sm.total,
        files: sm.files,
        dirs: sm.dirs,
        denied: sm.denied,
        cloud_bytes: sm.cloud_bytes,
        dormant_bytes: sm.dormant_bytes,
        old_bytes: old_bytes(root),
        hotspots,
        dormant,
        old,
        categories,
        extensions,
        growth: GrowthBrief::of(&g),
        notes: Vec::new(),
    };
    o.notes = notes(&o, scan);
    render(json, None, &o, |_, _| {
        let mut s = format!("{}\n", what(&o.source.root));
        for n in &o.notes {
            s += &format!("  - {n}\n");
        }
        s += "\nWhere the space is\n";
        let rows: Vec<Value> = o.hotspots.iter().map(|h| json!({"size": h.size, "path": h.path})).collect();
        s += &table(&rows, &["size", "path"], "", true);
        s += "\nBiggest folders not changed in a year\n";
        let rows: Vec<Value> = o.dormant.iter().map(|h| json!({"size": h.size, "newest": h.newest, "path": h.path})).collect();
        s += &table(&rows, &["size", "newest", "path"], "", true);
        s += "\nFolders with the most old files (last changed over a year ago)\n";
        let rows: Vec<Value> = o.old.iter().map(|h| json!({"old_bytes": h.old_bytes, "size": h.size, "path": h.path})).collect();
        s += &table(&rows, &["old_bytes", "size", "path"], "", true);
        s += "\nBy type\n";
        for c in &o.categories {
            let i = CAT_KEYS.iter().position(|k| *k == c.key).unwrap_or(CATS - 1);
            s += &format!("  {:<20} {:>10}  {}\n", CAT_NAMES[i], bytes(c.bytes), pct(c.bytes, o.scanned));
        }
        s
    })
}

/// Plain-language findings, computed from the figures in the report.
fn notes(o: &ReportOut, scan: &Scan) -> Vec<String> {
    let mut n = Vec::new();
    let total = o.scanned;
    if let Some(d) = &o.disk {
        n.push(format!("{} full: {} used of {}, {} free", pct(d.used, d.total), bytes(d.used), bytes(d.total), bytes(d.free)));
        if d.not_visible >= (1 << 30) && d.not_visible * 20 >= d.total {
            n.push(format!(
                "{} used on the drive is not visible to the scan (system files, folders that could not be read, skipped folders)",
                bytes(d.not_visible)
            ));
        }
    }
    // How few folders hold half of the bytes (files directly inside each folder).
    if total > 0 {
        let mut own: Vec<u64> = scan.nodes.iter().filter(|x| !x.removed).map(|x| x.own_size).collect();
        own.sort_unstable_by(|a, b| b.cmp(a));
        let sum: u64 = own.iter().sum();
        let (mut acc, mut k) = (0u64, 0u64);
        for b in &own {
            acc += b;
            k += 1;
            if acc * 2 >= sum {
                break;
            }
        }
        if sum > 0 {
            n.push(format!("{} of {} folders hold 50% of the bytes", int(k), int(own.len() as u64)));
        }
    }
    if let Some(top) = o.categories.first() {
        let i = CAT_KEYS.iter().position(|k| *k == top.key).unwrap_or(CATS - 1);
        n.push(format!("{} is the biggest type: {} ({})", CAT_NAMES[i], bytes(top.bytes), pct(top.bytes, total)));
    }
    if total > 0 && (o.dormant_bytes * 10 >= total || o.dormant_bytes >= (10 << 30)) {
        n.push(format!("{} ({}) is in folders where nothing has changed in a year", bytes(o.dormant_bytes), pct(o.dormant_bytes, total)));
    }
    for r in o.dormant.iter().take(3).filter(|r| r.size * 100 >= total.max(1)) {
        let name = r.path.rsplit(SEP).find(|s| !s.is_empty()).unwrap_or(&r.path);
        n.push(format!("{name} is {} and has not changed in a year", bytes(r.size)));
    }
    if total > 0 && o.old_bytes * 5 >= total {
        n.push(format!("{} ({}) is in old files, last changed over a year ago", bytes(o.old_bytes), pct(o.old_bytes, total)));
    }
    if o.denied > 0 {
        n.push(format!("{} folders could not be read; their contents are not counted", int(o.denied)));
    }
    if o.cloud_bytes > 0 {
        n.push(format!("{} of cloud-only files use no space on this computer and are not counted", bytes(o.cloud_bytes)));
    }
    match &o.growth {
        Some(g) if g.net != 0 => n.push(format!("{} since the scan {}", signed_bytes(g.net), ago(g.prev_at))),
        Some(g) => n.push(format!("No change in size since the scan {}", ago(g.prev_at))),
        None => {}
    }
    n
}

fn trash_cmd(a: &TrashArgs, env: &Env, json: bool) -> Result<String, Fail> {
    let _ = env;
    let path = absolute(&a.path);
    let meta = std::fs::symlink_metadata(&path).map_err(|e| Fail::io(&path, &e))?;
    let key = fsys::norm_key(&path);
    let is_root = key.is_empty() || fsys::list_drives().iter().any(|d| fsys::norm_key(&d.root) == key);
    if is_root {
        return Err(Fail::bad_args("Superblock will not move a whole drive to the trash"));
    }
    let size = match &a.from {
        Some(f) => {
            let d = from_file(f)?;
            find_node(&d.scan, &path).map(|id| d.scan.nodes[id as usize].size)
        }
        None => None,
    };
    let bin = if cfg!(windows) { "Recycle Bin" } else { "Trash" };
    let kind = if meta.is_dir() { "folder" } else { "file" };
    let size_text = size.map(|s| format!(" ({})", bytes(s))).unwrap_or_default();
    let message;
    let moved = if a.confirm {
        trash::delete(&path).map_err(|e| Fail::other(format!("Could not move {path} to the {bin}: {e}")))?;
        message = format!("Moved the {kind} {path}{size_text} to the {bin}. Restore it from there if you need it back.");
        true
    } else {
        message = format!("Would move the {kind} {path}{size_text} to the {bin}. Nothing was moved. Run again with --confirm to do it.");
        false
    };
    let o = TrashOut { schema: SCHEMA, path, moved, size, message };
    render(json, None, &o, |_, _| format!("{}\n", o.message))
}

// ------------------------------------------------------------------ schema

/// The JSON Schema of every output, generated from the structs in `out.rs`.
pub fn schema_doc() -> Value {
    let mut m = serde_json::Map::new();
    macro_rules! add {
        ($name:literal, $t:ty) => {
            m.insert($name.to_string(), serde_json::to_value(schemars::schema_for!($t)).unwrap_or(Value::Null));
        };
    }
    add!("drives", DrivesOut);
    add!("scan", ScanOut);
    add!("top", TopOut);
    add!("ls", LsOut);
    add!("show", ShowOut);
    add!("types", TypesOut);
    add!("age", AgeOut);
    add!("growth", GrowthOut);
    add!("report", ReportOut);
    add!("trash", TrashOut);
    add!("error", ErrorOut);
    json!({
        "schema": SCHEMA,
        "about": "One JSON Schema per command. Sizes are bytes (integers), times are Unix seconds, every output starts with \"schema\": 1.",
        "outputs": m
    })
}

#[cfg(test)]
mod tests;
