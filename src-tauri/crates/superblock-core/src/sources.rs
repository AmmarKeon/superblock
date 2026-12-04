//! Download sources: the website a file was downloaded from, as the operating
//! system recorded it next to the file (issue #7).
//!
//! - Windows: the `Zone.Identifier` alternate data stream (`HostUrl=`, `ReferrerUrl=`, `ZoneId=`).
//! - macOS: the `com.apple.metadata:kMDItemWhereFroms` extended attribute (a binary plist
//!   array of strings), then the downloading app from `com.apple.quarantine`.
//! - Linux: the `user.xdg.origin.url` and `user.xdg.referrer.url` extended attributes.
//!
//! This reads metadata attached to files, never their contents. It never runs during the
//! normal scan: only for one folder on demand, or in an opt-in pass the user starts. The
//! results are kept in memory for the session and never written anywhere.

use crate::fsys::{self, EntryKind, SEP};
use crate::scan::Scan;
use parking_lot::Mutex;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};

/// Files read per folder when one folder is opened on demand.
pub const FOLDER_CAP: usize = 5_000;

/// What the operating system recorded about where one file came from.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Record {
    /// The download address, as recorded (may hold a query string with tokens).
    pub url: Option<String>,
    pub referrer: Option<String>,
    /// Windows security zone: 0 this computer, 1 intranet, 2 trusted, 3 internet, 4 restricted.
    pub zone: Option<u8>,
    /// The app that downloaded it (macOS quarantine), when no address is known.
    pub agent: Option<String>,
}

/// How a file's source is grouped: by site when an address is known, otherwise by the
/// downloading app, otherwise by the Windows zone.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Site,
    App,
    Zone,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Key {
    pub kind: Kind,
    /// The registrable domain (`github.com`), the app name, or the zone name.
    pub name: String,
}

/// One file with a recorded source, kept in memory for the session.
#[derive(Clone, Debug)]
pub struct FileSource {
    pub name: String,
    pub size: u64,
    pub mtime: i64,
    pub key: Key,
    /// The full host (`objects.githubusercontent.com`), shown on hover.
    pub host: String,
    /// The recorded address, only ever handed out when the user copies it.
    pub url: Option<String>,
}

/// The sources found for the files directly in one folder.
#[derive(Clone, Debug, Default)]
pub struct FolderSources {
    pub files: Vec<FileSource>,
    /// Files whose metadata was read, with or without a source.
    pub checked: u32,
    /// Files checked that had nothing recorded.
    pub unknown_files: u32,
    pub unknown_bytes: u64,
    /// More than `FOLDER_CAP` files: only the first ones were read.
    pub capped: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PassState {
    #[default]
    None,
    Running,
    Done,
    Cancelled,
}

/// Every source read for one scan, by folder (node index). Filled lazily.
#[derive(Default)]
pub struct Index {
    pub folders: HashMap<u32, FolderSources>,
    pub pass: PassState,
}

impl Index {
    /// Drops what was read inside a folder moved to the trash: nodes `id..id + span`.
    pub fn remove_subtree(&mut self, id: u32, span: u32) {
        let end = id.saturating_add(span);
        self.folders.retain(|&k, _| k < id || k >= end);
    }
}

// ---------------------------------------------------------------------------
// Reading, per OS
// ---------------------------------------------------------------------------

/// Reads what the OS recorded about where `path` came from. None when nothing is
/// recorded, the file system can't hold it (FAT, exFAT, no `user.*` xattrs), or any error.
pub fn read(path: &str) -> Option<Record> {
    let r = read_os(path)?;
    (r.url.is_some() || r.agent.is_some() || r.zone.is_some()).then_some(r)
}

#[cfg(windows)]
fn read_os(path: &str) -> Option<Record> {
    use std::io::Read;
    // std opens with CreateFileW, read access only and FILE_SHARE_READ | FILE_SHARE_WRITE |
    // FILE_SHARE_DELETE, so nothing else is ever blocked; it adds the `\\?\` prefix for long
    // paths. A file without the stream fails fast with ERROR_FILE_NOT_FOUND.
    let f = std::fs::File::open(format!("{path}:Zone.Identifier")).ok()?;
    let mut buf = Vec::with_capacity(512);
    f.take(4096).read_to_end(&mut buf).ok()?;
    Some(parse_zone_identifier(&decode_text(&buf)))
}

#[cfg(unix)]
fn read_os(path: &str) -> Option<Record> {
    #[cfg(target_os = "macos")]
    {
        let mut r = Record::default();
        if let Some(froms) = get_xattr(path, "com.apple.metadata:kMDItemWhereFroms").and_then(|b| parse_where_froms(&b)) {
            let mut urls = froms.into_iter().filter(|s| host_of(s).is_some());
            r.url = urls.next();
            r.referrer = urls.next();
        }
        if r.url.is_none() {
            r.agent = get_xattr(path, "com.apple.quarantine").and_then(|b| parse_quarantine(&String::from_utf8_lossy(&b)));
        }
        Some(r)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let text = |name| get_xattr(path, name).map(|b| decode_text(&b).trim().to_string()).filter(|s| !s.is_empty());
        Some(Record { url: text("user.xdg.origin.url"), referrer: text("user.xdg.referrer.url"), ..Default::default() })
    }
}

/// One extended attribute, without following symlinks. None when absent or unreadable.
#[cfg(unix)]
pub fn get_xattr(path: &str, name: &str) -> Option<Vec<u8>> {
    use std::ffi::CString;
    let p = CString::new(path).ok()?;
    let n = CString::new(name).ok()?;
    #[cfg(target_os = "macos")]
    let get = |buf: &mut [u8]| -> isize {
        unsafe { libc::getxattr(p.as_ptr(), n.as_ptr(), buf.as_mut_ptr().cast(), buf.len(), 0, libc::XATTR_NOFOLLOW) }
    };
    #[cfg(not(target_os = "macos"))]
    let get = |buf: &mut [u8]| -> isize { unsafe { libc::lgetxattr(p.as_ptr(), n.as_ptr(), buf.as_mut_ptr().cast(), buf.len()) } };
    let mut buf = vec![0u8; 4096];
    let mut got = get(&mut buf);
    if got < 0 && std::io::Error::last_os_error().raw_os_error() == Some(libc::ERANGE) {
        // Bigger than 4 KB: ask for the size, and refuse anything silly.
        let size = get(&mut []);
        if size <= 0 || size > 1 << 16 {
            return None;
        }
        buf = vec![0u8; size as usize];
        got = get(&mut buf);
    }
    if got < 0 {
        return None;
    }
    buf.truncate(got as usize);
    Some(buf)
}

/// Text that may be UTF-16 with a byte-order mark (some Windows tools write that) or UTF-8.
fn decode_text(b: &[u8]) -> String {
    if b.len() >= 2 && b[0] == 0xFF && b[1] == 0xFE {
        let units: Vec<u16> = b[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        return String::from_utf16_lossy(&units);
    }
    let b = b.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(b);
    String::from_utf8_lossy(b).trim_end_matches('\0').to_string()
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/// Parses a `Zone.Identifier` stream: INI text with `[ZoneTransfer]`, `ZoneId=3`,
/// and on Windows 10+ usually `HostUrl=` and `ReferrerUrl=`.
pub fn parse_zone_identifier(text: &str) -> Record {
    let mut r = Record::default();
    for line in text.lines() {
        let Some((k, v)) = line.split_once('=') else { continue };
        let v = v.trim();
        match k.trim().to_ascii_lowercase().as_str() {
            "zoneid" => r.zone = v.parse().ok(),
            // `about:internet` and similar placeholders carry no address.
            "hosturl" if host_of(v).is_some() => r.url = Some(v.to_string()),
            "referrerurl" if host_of(v).is_some() => r.referrer = Some(v.to_string()),
            _ => {}
        }
    }
    r
}

/// The downloading app from `com.apple.quarantine`: `flags;timestamp;agent;UUID`.
pub fn parse_quarantine(text: &str) -> Option<String> {
    let agent = text.trim_end_matches('\0').split(';').nth(2)?.trim();
    (!agent.is_empty()).then(|| agent.to_string())
}

/// The strings in `kMDItemWhereFroms`: a binary plist holding an array of strings
/// (or, rarely, one string). Also accepts the XML form. None if it isn't either.
pub fn parse_where_froms(b: &[u8]) -> Option<Vec<String>> {
    if b.starts_with(b"bplist00") {
        return bplist_strings(b);
    }
    let text = std::str::from_utf8(b).ok()?;
    if !text.trim_start().starts_with("<?xml") && !text.contains("<plist") {
        return None;
    }
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(i) = rest.find("<string>") {
        rest = &rest[i + 8..];
        let end = rest.find("</string>")?;
        out.push(xml_unescape(&rest[..end]));
        rest = &rest[end + 9..];
    }
    Some(out)
}

fn xml_unescape(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

/// A minimal binary plist reader: just enough for an array of strings.
fn bplist_strings(b: &[u8]) -> Option<Vec<String>> {
    if b.len() < 8 + 32 {
        return None;
    }
    let t = &b[b.len() - 32..];
    let off_size = t[6] as usize;
    let ref_size = t[7] as usize;
    let num = be(&t[8..16])? as usize;
    let top = be(&t[16..24])? as usize;
    let table = be(&t[24..32])? as usize;
    if !(1..=8).contains(&off_size) || !(1..=8).contains(&ref_size) || top >= num {
        return None;
    }
    let offset = |i: usize| -> Option<usize> {
        let at = table.checked_add(i.checked_mul(off_size)?)?;
        Some(be(b.get(at..at + off_size)?)? as usize)
    };
    // Marker's low nibble is the length, or 0xF and an int object follows.
    let len_at = |at: usize| -> Option<(usize, usize)> {
        let low = (*b.get(at)? & 0x0F) as usize;
        if low != 0x0F {
            return Some((low, at + 1));
        }
        let m = *b.get(at + 1)?;
        if m & 0xF0 != 0x10 {
            return None;
        }
        let n = 1usize << (m & 0x0F);
        Some((be(b.get(at + 2..at + 2 + n)?)? as usize, at + 2 + n))
    };
    let string = |i: usize| -> Option<String> {
        let at = offset(i)?;
        let (len, start) = len_at(at)?;
        match b.get(at)? >> 4 {
            0x5 => Some(String::from_utf8_lossy(b.get(start..start.checked_add(len)?)?).into_owned()),
            0x6 => {
                let raw = b.get(start..start.checked_add(len.checked_mul(2)?)?)?;
                let units: Vec<u16> = raw.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
                Some(String::from_utf16_lossy(&units))
            }
            _ => None,
        }
    };
    let at = offset(top)?;
    match b.get(at)? >> 4 {
        0xA => {
            let (count, start) = len_at(at)?;
            let mut out = Vec::with_capacity(count.min(16));
            for k in 0..count.min(64) {
                let r = start.checked_add(k.checked_mul(ref_size)?)?;
                let idx = be(b.get(r..r + ref_size)?)? as usize;
                if idx >= num {
                    return None;
                }
                // Non-string entries (rare) are skipped rather than failing the whole list.
                if let Some(s) = string(idx) {
                    out.push(s);
                }
            }
            Some(out)
        }
        0x5 | 0x6 => Some(vec![string(top)?]),
        _ => None,
    }
}

/// Big-endian unsigned integer of 1 to 8 bytes.
fn be(b: &[u8]) -> Option<u64> {
    if b.is_empty() || b.len() > 8 {
        return None;
    }
    Some(b.iter().fold(0u64, |a, &x| (a << 8) | x as u64))
}

// ---------------------------------------------------------------------------
// Addresses and domains
// ---------------------------------------------------------------------------

/// The lower-cased host of a web address (http, https, ftp), without port or user info.
/// `blob:https://…` addresses use the page they came from. None for anything else.
pub fn host_of(url: &str) -> Option<String> {
    let u = url.trim();
    let u = u.strip_prefix("blob:").unwrap_or(u);
    let (scheme, rest) = u.split_once("://")?;
    if !matches!(scheme.to_ascii_lowercase().as_str(), "http" | "https" | "ftp" | "ftps") {
        return None;
    }
    let auth = rest.split(['/', '?', '#']).next()?;
    let auth = auth.rsplit_once('@').map_or(auth, |(_, h)| h);
    let host = if let Some(v6) = auth.strip_prefix('[') {
        v6.split(']').next()?
    } else {
        auth.split(':').next()?
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    (!host.is_empty()).then_some(host)
}

/// An address without its query string, fragment or user info, for anything a person sees.
pub fn strip_query(url: &str) -> String {
    let u = url.trim();
    let end = u.find(['?', '#']).unwrap_or(u.len());
    let u = &u[..end];
    match u.split_once("://") {
        Some((scheme, rest)) => {
            let (auth, path) = rest.split_at(rest.find('/').unwrap_or(rest.len()));
            let auth = auth.rsplit_once('@').map_or(auth, |(_, h)| h);
            format!("{scheme}://{auth}{path}")
        }
        None => u.to_string(),
    }
}

/// Public suffixes with more than one label that downloads commonly come from, plus a few
/// hosting suffixes where each subdomain belongs to someone else. Everything else is
/// treated as a one-label suffix (`.com`, `.de`, `.io`).
const MULTI_SUFFIXES: &[&str] = &[
    "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "net.uk", "ltd.uk", "plc.uk", "nhs.uk", "sch.uk",
    "com.au", "net.au", "org.au", "edu.au", "gov.au", "asn.au", "id.au",
    "co.nz", "net.nz", "org.nz", "govt.nz", "ac.nz",
    "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp", "gr.jp",
    "co.kr", "or.kr", "ne.kr", "go.kr", "ac.kr",
    "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn",
    "com.hk", "org.hk", "net.hk", "edu.hk", "gov.hk",
    "com.tw", "org.tw", "net.tw", "edu.tw", "gov.tw",
    "com.sg", "edu.sg", "gov.sg", "com.my", "edu.my", "gov.my",
    "co.in", "net.in", "org.in", "ac.in", "gov.in", "firm.in", "gen.in", "ind.in",
    "co.id", "ac.id", "go.id", "or.id", "web.id",
    "com.br", "net.br", "org.br", "gov.br", "edu.br",
    "com.ar", "com.mx", "org.mx", "gob.mx", "com.co", "com.pe", "com.ve", "com.uy", "com.ec", "cl.cl",
    "co.za", "org.za", "gov.za", "ac.za", "com.ng", "co.ke", "com.eg",
    "com.tr", "org.tr", "gov.tr", "edu.tr", "net.tr",
    "co.il", "org.il", "ac.il", "gov.il", "com.sa", "gov.sa", "com.pk", "com.bd", "com.vn", "com.ph",
    "com.ua", "org.ua", "gov.ua", "com.pl", "net.pl", "org.pl", "co.at", "or.at", "ac.at",
    "com.ru", "org.ru", "net.ru", "co.th", "ac.th", "go.th", "in.th",
    "github.io", "gitlab.io", "pages.dev", "workers.dev", "netlify.app", "vercel.app", "herokuapp.com",
    "blogspot.com", "web.app", "firebaseapp.com", "azurewebsites.net", "s3.amazonaws.com",
];

/// The registrable domain used to group sources: `dl.google.com` → `google.com`,
/// `news.bbc.co.uk` → `bbc.co.uk`. IP addresses and single-label hosts stay as they are.
pub fn registrable_domain(host: &str) -> String {
    let h = host.trim_end_matches('.').to_ascii_lowercase();
    let is_ip = h.contains(':') || (h.split('.').count() == 4 && h.split('.').all(|p| p.parse::<u8>().is_ok()));
    if is_ip || !h.contains('.') {
        return h;
    }
    let suffix_len = MULTI_SUFFIXES
        .iter()
        .filter(|s| h == **s || h.ends_with(&format!(".{s}")))
        .map(|s| s.len())
        .max();
    let Some(len) = suffix_len else {
        // One-label suffix: keep the last two labels.
        let mut parts = h.rsplitn(3, '.');
        let (tld, name) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
        return format!("{name}.{tld}");
    };
    if h.len() == len {
        return h; // the suffix itself
    }
    let head = &h[..h.len() - len - 1];
    let label = head.rsplit('.').next().unwrap_or(head);
    format!("{label}.{}", &h[h.len() - len..])
}

/// Plain-English name for a Windows security zone.
pub fn zone_name(z: u8) -> &'static str {
    match z {
        0 => "This computer",
        1 => "Local network",
        2 => "Trusted sites",
        3 => "Internet",
        4 => "Restricted sites",
        _ => "Unknown zone",
    }
}

/// How a record is grouped, and the host to show on hover. None when nothing useful.
pub fn group(r: &Record) -> Option<(Key, String)> {
    if let Some(host) = r.url.as_deref().and_then(host_of) {
        return Some((Key { kind: Kind::Site, name: registrable_domain(&host) }, host));
    }
    // No download address: the page that linked to it is the next best thing.
    if let Some(host) = r.referrer.as_deref().and_then(host_of) {
        return Some((Key { kind: Kind::Site, name: registrable_domain(&host) }, host));
    }
    if let Some(a) = &r.agent {
        return Some((Key { kind: Kind::App, name: a.clone() }, String::new()));
    }
    r.zone.map(|z| (Key { kind: Kind::Zone, name: zone_name(z).to_string() }, String::new()))
}

// ---------------------------------------------------------------------------
// Reading folders
// ---------------------------------------------------------------------------

/// Reads the sources of the files directly inside `dir`, at most `cap` of them.
/// Cloud-only files are never touched (opening them could download them).
pub fn read_folder(devs: &fsys::Devices, dir: &str, cap: usize, cancel: &AtomicBool) -> FolderSources {
    let mut out = FolderSources::default();
    let Ok(entries) = devs.list_dir(dir, devs.device_of(dir)) else { return out };
    let mut path = String::with_capacity(dir.len() + 64);
    for e in entries.into_iter().filter(|e| e.kind == EntryKind::File) {
        if out.checked as usize >= cap {
            out.capped = true;
            break;
        }
        if cancel.load(Relaxed) {
            break;
        }
        path.clear();
        path.push_str(dir);
        if !path.ends_with(SEP) {
            path.push(SEP);
        }
        path.push_str(&e.name);
        out.checked += 1;
        match read(&path).as_ref().and_then(|r| group(r).map(|g| (g, r.url.clone().or(r.referrer.clone())))) {
            Some(((key, host), url)) => out.files.push(FileSource { name: e.name, size: e.size, mtime: e.mtime, key, host, url }),
            None => {
                out.unknown_files += 1;
                out.unknown_bytes += e.size;
            }
        }
    }
    out
}

/// True for folders downloads never live in, skipped by the whole-scan pass:
/// `Windows`, `Program Files*`, `ProgramData` at a drive root, `/usr`, `/System`,
/// `/Library` and friends, and app bundles anywhere.
pub fn is_system_tree(path: &str) -> bool {
    let p = path.replace('\\', "/");
    if p.split('/').any(|c| c.len() > 4 && c.to_ascii_lowercase().ends_with(".app")) {
        return true;
    }
    // Windows: the first folder below a drive root (`C:\Windows`).
    let bytes = p.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' {
        let first = p[2..].trim_start_matches('/').split('/').next().unwrap_or("").to_ascii_lowercase();
        return first == "windows"
            || first.starts_with("program files")
            || first == "programdata"
            || first == "$recycle.bin"
            || first == "system volume information"
            || first == "$windows.~bt"
            || first == "$windows.~ws";
    }
    const UNIX: &[&str] = &["/usr", "/System", "/Library", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/boot", "/proc", "/sys", "/dev", "/run", "/snap", "/private/var", "/opt/homebrew", "/nix"];
    UNIX.iter().any(|r| p == *r || p.starts_with(&format!("{r}/")))
}

/// Progress of the whole-scan pass, read by a ticker thread.
#[derive(Default)]
pub struct PassProgress {
    pub folders_total: AtomicU64,
    pub folders_done: AtomicU64,
    pub files_checked: AtomicU64,
    pub found: AtomicU64,
    pub cancel: AtomicBool,
}

/// The folders the whole-scan pass reads: every folder of the scan with files directly
/// in it, not removed, not already read, and not in a system tree.
pub fn pass_folders(scan: &Scan, already: &Index) -> Vec<(u32, String)> {
    let mut skip = vec![false; scan.nodes.len()];
    let mut out = Vec::new();
    for (i, n) in scan.nodes.iter().enumerate() {
        if i == 0 && scan.is_multi() {
            continue;
        }
        // Preorder: a parent always comes before its children.
        let parent_skipped = n.parent != u32::MAX && skip[n.parent as usize];
        if n.removed || parent_skipped {
            skip[i] = true;
            continue;
        }
        let path = scan.path_of(i as u32);
        if is_system_tree(&path) {
            skip[i] = true;
            continue;
        }
        if n.own_files > 0 && !n.denied && !already.folders.contains_key(&(i as u32)) {
            out.push((i as u32, path));
        }
    }
    out
}

/// Reads every folder in `folders` in parallel, handing each result to `sink` as it is
/// read. Stops early when `progress.cancel` is set.
pub fn run_pass(folders: &[(u32, String)], progress: &PassProgress, sink: &Mutex<Index>) {
    let devs = fsys::Devices::new();
    progress.folders_total.store(folders.len() as u64, Relaxed);
    folders.par_iter().for_each(|(id, path)| {
        if progress.cancel.load(Relaxed) {
            return;
        }
        let r = read_folder(&devs, path, usize::MAX, &progress.cancel);
        progress.files_checked.fetch_add(r.checked as u64, Relaxed);
        progress.found.fetch_add(r.files.len() as u64, Relaxed);
        progress.folders_done.fetch_add(1, Relaxed);
        if !progress.cancel.load(Relaxed) && r.checked > 0 {
            sink.lock().folders.insert(*id, r);
        }
    });
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

#[derive(Serialize, Clone, Debug)]
pub struct SourceStat {
    pub domain: String,
    pub kind: Kind,
    pub bytes: u64,
    pub files: u64,
    /// Up to three full hosts seen for this domain, most bytes first, for hover text.
    pub hosts: Vec<String>,
    /// Folders holding its files, for "open the folders".
    pub folders: u64,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct SourceList {
    pub rows: Vec<SourceStat>,
    /// Sources in total before `limit`.
    pub matched: usize,
    pub checked_files: u64,
    pub unknown_files: u64,
    pub unknown_bytes: u64,
    /// Folders inside `within` whose files were read.
    pub folders_read: u64,
    /// Some folder had more than `FOLDER_CAP` files and was only partly read.
    pub capped: bool,
    pub pass: PassState,
}

fn range(scan: &Scan, within: Option<u32>) -> std::ops::Range<u32> {
    let w = within.unwrap_or(0);
    let span = scan.nodes.get(w as usize).map_or(0, |n| n.span);
    w..w + span
}

/// Download sources of every file read inside `within` (the whole scan when None),
/// biggest first.
pub fn sources(scan: &Scan, index: &Index, within: Option<u32>, limit: usize) -> SourceList {
    let r = range(scan, within);
    let mut out = SourceList { pass: index.pass, ..Default::default() };
    let mut by: HashMap<&Key, (u64, u64, HashMap<&str, u64>, u64)> = HashMap::new();
    for (&id, f) in &index.folders {
        if !r.contains(&id) || scan.nodes.get(id as usize).is_none_or(|n| n.removed) {
            continue;
        }
        out.folders_read += 1;
        out.checked_files += f.checked as u64;
        out.unknown_files += f.unknown_files as u64;
        out.unknown_bytes += f.unknown_bytes;
        out.capped |= f.capped;
        let mut seen_here: Vec<&Key> = Vec::new();
        for file in &f.files {
            let e = by.entry(&file.key).or_default();
            e.0 += file.size;
            e.1 += 1;
            if !file.host.is_empty() {
                *e.2.entry(file.host.as_str()).or_default() += file.size;
            }
            if !seen_here.contains(&&file.key) {
                seen_here.push(&file.key);
                e.3 += 1;
            }
        }
    }
    let mut rows: Vec<SourceStat> = by
        .into_iter()
        .map(|(k, (bytes, files, hosts, folders))| {
            let mut hosts: Vec<(&str, u64)> = hosts.into_iter().collect();
            hosts.sort_unstable_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
            SourceStat { domain: k.name.clone(), kind: k.kind, bytes, files, hosts: hosts.into_iter().take(3).map(|h| h.0.to_string()).collect(), folders }
        })
        .collect();
    rows.sort_unstable_by(|a, b| b.bytes.cmp(&a.bytes).then(a.domain.cmp(&b.domain)));
    out.matched = rows.len();
    rows.truncate(limit);
    out.rows = rows;
    out
}

#[derive(Serialize, Clone, Debug)]
pub struct SourceFile {
    /// The folder (node) the file is in.
    pub folder: u32,
    pub folder_path: String,
    pub name: String,
    pub size: u64,
    pub mtime: i64,
    pub host: String,
    /// The address without query string or user info; the full one only via `source_address`.
    pub address: Option<String>,
}

/// The files from one source inside `within`, biggest first.
pub fn source_files(scan: &Scan, index: &Index, domain: &str, kind: Kind, within: Option<u32>, limit: usize) -> Vec<SourceFile> {
    let r = range(scan, within);
    let mut out: Vec<SourceFile> = Vec::new();
    for (&id, f) in &index.folders {
        if !r.contains(&id) || scan.nodes.get(id as usize).is_none_or(|n| n.removed) {
            continue;
        }
        let mut folder_path: Option<String> = None;
        for file in f.files.iter().filter(|x| x.key.kind == kind && x.key.name == domain) {
            let fp = folder_path.get_or_insert_with(|| scan.path_of(id)).clone();
            out.push(SourceFile {
                folder: id,
                folder_path: fp,
                name: file.name.clone(),
                size: file.size,
                mtime: file.mtime,
                host: file.host.clone(),
                address: file.url.as_deref().map(strip_query),
            });
        }
    }
    out.sort_unstable_by(|a, b| b.size.cmp(&a.size).then(a.name.cmp(&b.name)));
    out.truncate(limit);
    out
}

/// The full recorded address of one file, for an explicit copy only.
pub fn source_address(index: &Index, folder: u32, name: &str) -> Option<String> {
    index.folders.get(&folder)?.files.iter().find(|f| f.name == name)?.url.clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zone_identifier_with_addresses() {
        let text = "[ZoneTransfer]\r\nZoneId=3\r\nReferrerUrl=https://github.com/owner/repo/releases\r\nHostUrl=https://objects.githubusercontent.com/x/app.zip?token=SECRET\r\n";
        let r = parse_zone_identifier(text);
        assert_eq!(r.zone, Some(3));
        assert_eq!(r.url.as_deref(), Some("https://objects.githubusercontent.com/x/app.zip?token=SECRET"));
        assert_eq!(r.referrer.as_deref(), Some("https://github.com/owner/repo/releases"));
        let (key, host) = group(&r).unwrap();
        assert_eq!(key, Key { kind: Kind::Site, name: "githubusercontent.com".into() });
        assert_eq!(host, "objects.githubusercontent.com");
    }

    #[test]
    fn zone_identifier_without_address() {
        // Older Windows, or a placeholder address: only the zone is known.
        let r = parse_zone_identifier("[ZoneTransfer]\nZoneId=3\nHostUrl=about:internet\n");
        assert_eq!(r.url, None);
        assert_eq!(group(&r).unwrap().0, Key { kind: Kind::Zone, name: "Internet".into() });
        // Case and spacing don't matter.
        let r = parse_zone_identifier("[zonetransfer]\n zoneid = 1 \n");
        assert_eq!(r.zone, Some(1));
        assert_eq!(group(&r).unwrap().0.name, "Local network");
        assert_eq!(group(&parse_zone_identifier("")), None);
    }

    #[test]
    fn zone_identifier_utf16() {
        let mut b = vec![0xFF, 0xFE];
        for u in "[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://dl.google.com/a.exe\r\n".encode_utf16() {
            b.extend_from_slice(&u.to_le_bytes());
        }
        let r = parse_zone_identifier(&decode_text(&b));
        assert_eq!(group(&r).unwrap().0.name, "google.com");
    }

    /// Builds a binary plist holding an array of strings, like Safari writes.
    fn bplist(strings: &[&str], utf16: bool) -> Vec<u8> {
        let mut b = b"bplist00".to_vec();
        let mut offsets = vec![];
        offsets.push(b.len());
        b.push(0xA0 | strings.len() as u8);
        for i in 0..strings.len() {
            b.push(i as u8 + 1);
        }
        for s in strings {
            offsets.push(b.len());
            let units: Vec<u16> = s.encode_utf16().collect();
            let len = if utf16 { units.len() } else { s.len() };
            let marker = if utf16 { 0x60 } else { 0x50 };
            if len < 15 {
                b.push(marker | len as u8);
            } else {
                b.extend_from_slice(&[marker | 0x0F, 0x11, (len >> 8) as u8, len as u8]);
            }
            if utf16 {
                units.iter().for_each(|u| b.extend_from_slice(&u.to_be_bytes()));
            } else {
                b.extend_from_slice(s.as_bytes());
            }
        }
        let table = b.len();
        for o in &offsets {
            b.extend_from_slice(&(*o as u16).to_be_bytes());
        }
        b.extend_from_slice(&[0, 0, 0, 0, 0, 0, 2, 1]);
        b.extend_from_slice(&(offsets.len() as u64).to_be_bytes());
        b.extend_from_slice(&0u64.to_be_bytes());
        b.extend_from_slice(&(table as u64).to_be_bytes());
        b
    }

    #[test]
    fn where_froms_binary_plist() {
        let urls = ["https://dl.google.com/chrome/install/ChromeSetup.exe?x=1", "https://www.google.com/chrome/"];
        assert_eq!(parse_where_froms(&bplist(&urls, false)).unwrap(), urls);
        assert_eq!(parse_where_froms(&bplist(&["https://example.org/ünïcode.zip"], true)).unwrap(), ["https://example.org/ünïcode.zip"]);
        // A short string (length in the marker) and AirDrop's device name.
        assert_eq!(parse_where_froms(&bplist(&["Alex's iPhone"], false)).unwrap(), ["Alex's iPhone"]);
    }

    #[test]
    fn where_froms_rejects_garbage() {
        assert_eq!(parse_where_froms(b"bplist00"), None);
        assert_eq!(parse_where_froms(b"not a plist at all"), None);
        let mut b = bplist(&["https://a.com/x"], false);
        let n = b.len();
        b[n - 9] = 200; // offset table points past the end
        assert_eq!(parse_where_froms(&b), None);
        // Truncated anywhere: never panics.
        let full = bplist(&["https://a.com/x", "https://b.com/y"], false);
        for cut in 0..full.len() {
            let _ = parse_where_froms(&full[..cut]);
        }
    }

    #[test]
    fn where_froms_xml_plist() {
        let x = r#"<?xml version="1.0"?><plist version="1.0"><array><string>https://a.com/f?a=1&amp;b=2</string><string>https://a.com/</string></array></plist>"#;
        assert_eq!(parse_where_froms(x.as_bytes()).unwrap(), ["https://a.com/f?a=1&b=2", "https://a.com/"]);
    }

    #[test]
    fn quarantine_agent() {
        assert_eq!(parse_quarantine("0083;65a1b2c3;Safari;8A2B-UUID").as_deref(), Some("Safari"));
        assert_eq!(parse_quarantine("0081;65a1b2c3;Google Chrome;").as_deref(), Some("Google Chrome"));
        assert_eq!(parse_quarantine("0081;65a1b2c3;;"), None);
        assert_eq!(parse_quarantine("garbage"), None);
    }

    #[test]
    fn domains() {
        for (host, want) in [
            ("dl.google.com", "google.com"),
            ("google.com", "google.com"),
            ("news.bbc.co.uk", "bbc.co.uk"),
            ("bbc.co.uk", "bbc.co.uk"),
            ("co.uk", "co.uk"),
            ("cdn.steamstatic.com", "steamstatic.com"),
            ("a.b.c.example.com.au", "example.com.au"),
            ("owner.github.io", "owner.github.io"),
            ("WWW.Example.COM.", "example.com"),
            ("192.168.1.20", "192.168.1.20"),
            ("localhost", "localhost"),
        ] {
            assert_eq!(registrable_domain(host), want, "{host}");
        }
        assert_eq!(host_of("https://user:pw@Files.Example.com:8443/a?b").as_deref(), Some("files.example.com"));
        assert_eq!(host_of("blob:https://web.whatsapp.com/1234").as_deref(), Some("web.whatsapp.com"));
        assert_eq!(host_of("http://[::1]:80/x").as_deref(), Some("::1"));
        assert_eq!(host_of("about:internet"), None);
        assert_eq!(host_of("file:///C:/x.zip"), None);
        assert_eq!(host_of("data:text/plain,hi"), None);
    }

    #[test]
    fn query_strings_are_stripped() {
        assert_eq!(strip_query("https://a.com/f.zip?token=abc&x=1"), "https://a.com/f.zip");
        assert_eq!(strip_query("https://a.com/f.zip#frag"), "https://a.com/f.zip");
        assert_eq!(strip_query("https://me:secret@a.com/f.zip"), "https://a.com/f.zip");
        assert_eq!(strip_query("https://a.com?x"), "https://a.com");
        assert_eq!(strip_query("https://a.com/plain"), "https://a.com/plain");
    }

    #[test]
    fn referrer_when_no_download_address() {
        let r = Record { referrer: Some("https://www.mozilla.org/firefox/".into()), zone: Some(3), ..Default::default() };
        assert_eq!(group(&r).unwrap().0.name, "mozilla.org");
        let r = Record { agent: Some("Safari".into()), ..Default::default() };
        assert_eq!(group(&r).unwrap().0, Key { kind: Kind::App, name: "Safari".into() });
    }

    #[test]
    fn system_trees() {
        assert!(is_system_tree(r"C:\Windows\System32"));
        assert!(is_system_tree(r"C:\Program Files (x86)\Steam"));
        assert!(is_system_tree(r"D:\ProgramData"));
        assert!(!is_system_tree(r"C:\Users\me\Downloads"));
        assert!(!is_system_tree(r"C:\Users\me\Windows"));
        assert!(is_system_tree("/usr/lib"));
        assert!(is_system_tree("/System/Library"));
        assert!(is_system_tree("/Library/Caches"));
        assert!(!is_system_tree("/Users/me/Library-notes"));
        assert!(!is_system_tree("/home/me/Downloads"));
        assert!(is_system_tree("/Applications/Safari.app/Contents"));
        assert!(!is_system_tree("/home/me/.app"));
    }

    #[test]
    fn remove_subtree_drops_entries() {
        let mut ix = Index::default();
        for id in [1, 5, 6, 9] {
            ix.folders.insert(id, FolderSources::default());
        }
        ix.remove_subtree(5, 3);
        let mut left: Vec<u32> = ix.folders.keys().copied().collect();
        left.sort();
        assert_eq!(left, [1, 9]);
    }

    /// Real extended attributes on a temp file. Skips quietly where the file system has no
    /// `user.*` xattrs (some tmpfs setups), which is exactly the "Unknown source" case.
    #[cfg(unix)]
    #[test]
    fn reads_xattrs_from_a_file() {
        use std::ffi::CString;
        let dir = std::env::temp_dir().join(format!("superblock-sources-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("setup.zip");
        std::fs::write(&file, b"x").unwrap();
        let path = file.to_str().unwrap().to_string();
        assert_eq!(read(&path), None, "a fresh file has no source");

        let set = |name: &str, value: &[u8]| -> bool {
            let (p, n) = (CString::new(path.clone()).unwrap(), CString::new(name).unwrap());
            #[cfg(target_os = "macos")]
            let rc = unsafe { libc::setxattr(p.as_ptr(), n.as_ptr(), value.as_ptr().cast(), value.len(), 0, 0) };
            #[cfg(not(target_os = "macos"))]
            let rc = unsafe { libc::setxattr(p.as_ptr(), n.as_ptr(), value.as_ptr().cast(), value.len(), 0) };
            rc == 0
        };

        #[cfg(target_os = "macos")]
        let ok = set("com.apple.metadata:kMDItemWhereFroms", &bplist(&["https://dl.example.co.uk/setup.zip?t=1", "https://example.co.uk/"], false));
        #[cfg(not(target_os = "macos"))]
        let ok = set("user.xdg.origin.url", b"https://dl.example.co.uk/setup.zip?t=1") && set("user.xdg.referrer.url", b"https://example.co.uk/");

        if ok {
            let r = read(&path).expect("source recorded");
            assert_eq!(r.url.as_deref(), Some("https://dl.example.co.uk/setup.zip?t=1"));
            assert_eq!(r.referrer.as_deref(), Some("https://example.co.uk/"));
            let f = read_folder(&fsys::Devices::new(), dir.to_str().unwrap(), FOLDER_CAP, &AtomicBool::new(false));
            assert_eq!((f.checked, f.files.len()), (1, 1));
            assert_eq!(f.files[0].key.name, "example.co.uk");
            assert_eq!(f.files[0].host, "dl.example.co.uk");
        } else {
            eprintln!("this file system has no user extended attributes; skipping");
        }

        #[cfg(target_os = "macos")]
        if set("com.apple.quarantine", b"0083;65a1b2c3;Safari;UUID") && set("com.apple.metadata:kMDItemWhereFroms", &bplist(&["Alex's iPhone"], false)) {
            // No address: the downloading app is used.
            assert_eq!(read(&path).unwrap().agent.as_deref(), Some("Safari"));
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn reads_zone_identifier_from_a_file() {
        let dir = std::env::temp_dir().join(format!("superblock-sources-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("setup.zip");
        std::fs::write(&file, b"x").unwrap();
        let path = file.to_str().unwrap().to_string();
        assert_eq!(read(&path), None, "a fresh file has no source");
        // Alternate data streams are only on NTFS/ReFS; skip quietly elsewhere.
        if std::fs::write(format!("{path}:Zone.Identifier"), "[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://dl.example.co.uk/setup.zip?t=1\r\n").is_ok() {
            let f = read_folder(&fsys::Devices::new(), dir.to_str().unwrap(), FOLDER_CAP, &AtomicBool::new(false));
            assert_eq!((f.checked, f.files.len()), (1, 1));
            assert_eq!(f.files[0].key.name, "example.co.uk");
            assert_eq!(f.files[0].url.as_deref(), Some("https://dl.example.co.uk/setup.zip?t=1"));
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
