//! Last opened: when each file was last opened, where each OS keeps it, and how far to trust it.
//!
//! - Windows: NTFS last access time, from the same `FindFirstFileExW` listing. Trusted by the
//!   `NtfsDisableLastAccessUpdate` setting plus a per-drive check that opens are recorded at all.
//! - Linux: `st_atime`, from the same `stat`. Trusted by the mount's atime option.
//! - macOS: Spotlight's `kMDItemLastUsedDate`, from one bulk query per scan root, joined by path.
//!
//! A file without a recorded time falls back to its last modified time; `coverage` says how many
//! files had one. Writing a file opens it, so last opened is never earlier than last modified.

use crate::scan::{AGES, CATS};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// How far a drive's last-opened times can be trusted. Ordered from best to worst.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Trust {
    Reliable,
    Partial,
    Unavailable,
}

/// The last-opened source of one scan root.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct UsedSource {
    pub root: String,
    pub kind: Trust,
    /// Share of files (0..1) with a recorded last-opened time; the rest use last modified.
    pub coverage: f32,
    /// Why, as a short code the UI turns into a sentence: `ntfs-on`, `ntfs-system`, `ntfs-off`,
    /// `ntfs-unknown`, `fat`, `fs-other`, `no-opens`, `relatime`, `strictatime`, `noatime`,
    /// `mount-unknown`, `spotlight`, `spotlight-off`.
    pub reason: std::borrow::Cow<'static, str>,
    #[serde(skip)]
    pub files: u64,
    #[serde(skip)]
    pub known: u64,
    /// Bytes by last-opened bucket × category, for this root only.
    #[serde(skip)]
    pub age_cat: [[u64; CATS]; AGES],
}

impl UsedSource {
    pub fn usable(&self) -> bool {
        self.kind != Trust::Unavailable
    }
}

/// What the walk counts about last-opened times, summed up the tree for each scan root.
#[derive(Clone)]
pub struct Tally {
    pub files: u64,
    /// Files with a recorded last-opened time.
    pub known: u64,
    /// Files opened after they were created and last written: proof that opens are recorded.
    pub opened: u64,
    pub age_cat: [[u64; CATS]; AGES],
}

impl Default for Tally {
    fn default() -> Self {
        Self { files: 0, known: 0, opened: 0, age_cat: [[0; CATS]; AGES] }
    }
}

impl Tally {
    pub fn count(&mut self, atime: i64, mtime: i64, btime: i64, bucket: usize, cat: usize, size: u64) {
        self.files += 1;
        if atime > 0 {
            self.known += 1;
        }
        if atime > mtime.max(btime) + 60 {
            self.opened += 1;
        }
        self.age_cat[bucket][cat] += size;
    }

    pub fn add(&mut self, o: &Tally) {
        self.files += o.files;
        self.known += o.known;
        self.opened += o.opened;
        for a in 0..AGES {
            for c in 0..CATS {
                self.age_cat[a][c] += o.age_cat[a][c];
            }
        }
    }
}

/// Final trust for a root: the platform's verdict, then what the files themselves show.
/// `check_opens` (Windows) turns a drive where almost no file was opened after it was
/// written into Unavailable: access updates are effectively off there.
pub fn decide(root: &str, base: (Trust, &'static str), t: &Tally, check_opens: bool) -> UsedSource {
    let coverage = if t.files == 0 { 1.0 } else { t.known as f32 / t.files as f32 };
    let (mut kind, mut reason) = base;
    if kind != Trust::Unavailable && check_opens && t.files >= 1000 && t.opened * 200 < t.files {
        (kind, reason) = (Trust::Unavailable, "no-opens");
    } else if kind == Trust::Reliable && coverage < 0.9 {
        kind = Trust::Partial;
    }
    UsedSource { root: root.to_string(), kind, coverage, reason: reason.into(), files: t.files, known: t.known, age_cat: t.age_cat }
}

/// `NtfsDisableLastAccessUpdate`: bit 0 set means updates are off, bit 1 set means Windows
/// manages the setting itself (on for small system drives, off for large ones).
pub fn ntfs_trust(value: Option<u32>) -> (Trust, &'static str) {
    match value {
        None => (Trust::Partial, "ntfs-unknown"),
        Some(v) if v & 1 != 0 => (Trust::Unavailable, "ntfs-off"),
        Some(v) if v & 2 != 0 => (Trust::Partial, "ntfs-system"),
        Some(_) => (Trust::Reliable, "ntfs-on"),
    }
}

/// Trust from the atime option of the mount holding `path`, read from `/proc/self/mountinfo`.
/// `noatime` never updates; `relatime` (the default) is good to the day; neither means strict.
pub fn mount_trust(mountinfo: &str, path: &str) -> (Trust, &'static str) {
    let mut best: Option<(usize, &str)> = None;
    for line in mountinfo.lines() {
        let f: Vec<&str> = line.split(' ').collect();
        if f.len() < 6 {
            continue;
        }
        let mp = f[4].replace("\\040", " ").replace("\\011", "\t").replace("\\134", "\\");
        let covers = mp == "/" || path == mp || path.strip_prefix(mp.as_str()).is_some_and(|r| r.starts_with('/'));
        // Later lines mount over earlier ones at the same point, so ties go to the later line.
        if covers && best.is_none_or(|(len, _)| mp.len() >= len) {
            best = Some((mp.len(), f[5]));
        }
    }
    match best {
        None => (Trust::Partial, "mount-unknown"),
        Some((_, opts)) => {
            let has = |o: &str| opts.split(',').any(|x| x == o);
            if has("noatime") {
                (Trust::Unavailable, "noatime")
            } else if has("relatime") {
                (Trust::Reliable, "relatime")
            } else {
                (Trust::Reliable, "strictatime")
            }
        }
    }
}

/// The platform's verdict for a scan root before any file is read.
#[cfg(windows)]
pub fn base_trust(root: &str) -> (Trust, &'static str) {
    let key = crate::fsys::norm_key(root);
    let fs = crate::fsys::list_drives()
        .into_iter()
        .filter(|d| key.starts_with(&crate::fsys::norm_key(&d.root)))
        .max_by_key(|d| d.root.len())
        .map(|d| d.fs.to_ascii_uppercase())
        .unwrap_or_default();
    match fs.as_str() {
        "NTFS" => ntfs_trust(ntfs_setting()),
        // FAT keeps a last-access date and exFAT a time; neither has an off switch.
        "FAT" | "FAT32" | "EXFAT" => (Trust::Reliable, "fat"),
        _ => (Trust::Partial, "fs-other"),
    }
}

#[cfg(windows)]
fn ntfs_setting() -> Option<u32> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD};
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (key, name) = (wide(r"SYSTEM\CurrentControlSet\Control\FileSystem"), wide("NtfsDisableLastAccessUpdate"));
    let (mut value, mut size) = (0u32, 4u32);
    let rc = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            key.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            &mut value as *mut u32 as *mut _,
            &mut size,
        )
    };
    (rc == 0).then_some(value)
}

#[cfg(target_os = "linux")]
pub fn base_trust(root: &str) -> (Trust, &'static str) {
    mount_trust(&std::fs::read_to_string("/proc/self/mountinfo").unwrap_or_default(), root)
}

#[cfg(all(unix, not(target_os = "linux"), not(target_os = "macos")))]
pub fn base_trust(_root: &str) -> (Trust, &'static str) {
    (Trust::Partial, "mount-unknown")
}

/// The platform's verdict for every root, and on macOS the Spotlight dates the walk joins.
pub fn prepare(roots: &[String]) -> (Vec<(Trust, &'static str)>, Option<Spot>) {
    #[cfg(target_os = "macos")]
    {
        let mut spot = Spot::default();
        let bases = roots
            .iter()
            .map(|r| if spotlight(r, &mut spot) > 0 { (Trust::Reliable, "spotlight") } else { (Trust::Unavailable, "spotlight-off") })
            .collect();
        (bases, Some(spot))
    }
    #[cfg(not(target_os = "macos"))]
    {
        (roots.iter().map(|r| base_trust(r)).collect(), None)
    }
}

/// Apps and other bundles: Spotlight dates the bundle when it's launched, not the files inside.
const BUNDLES: &[&str] = &[".app", ".bundle", ".framework", ".plugin", ".appex", ".prefPane", ".photoslibrary"];

/// Spotlight's last-used dates, by folder path and then file name, so the walk looks up each
/// folder once and each file without building its path.
#[derive(Default)]
pub struct Spot {
    by_dir: HashMap<String, HashMap<String, i64>>,
}

impl Spot {
    pub fn insert(&mut self, path: &str, t: i64) {
        let Some(i) = path.rfind('/') else { return };
        let dir = if i == 0 { "/" } else { &path[..i] };
        let name = &path[i + 1..];
        if !name.is_empty() && t > 0 {
            self.by_dir.entry(dir.to_string()).or_default().insert(name.to_string(), t);
        }
    }

    pub fn is_empty(&self) -> bool {
        self.by_dir.is_empty()
    }

    /// Dates for the entries directly inside `dir`.
    pub fn dir(&self, dir: &str) -> Option<&HashMap<String, i64>> {
        let d = dir.trim_end_matches('/');
        self.by_dir.get(if d.is_empty() { "/" } else { d })
    }

    /// Newest date of any app or bundle that `dir` is inside (or is), so files inside an app
    /// count as opened when the app was.
    pub fn bundle_date(&self, dir: &str) -> i64 {
        let d = dir.trim_end_matches('/');
        let mut best = 0;
        for (i, _) in d.match_indices('/') {
            let end = d[i + 1..].find('/').map_or(d.len(), |j| i + 1 + j);
            let name = &d[i + 1..end];
            if BUNDLES.iter().any(|b| name.len() > b.len() && name.ends_with(b)) {
                if let Some(t) = self.dir(if i == 0 { "/" } else { &d[..i] }).and_then(|m| m.get(name)) {
                    best = best.max(*t);
                }
            }
        }
        best
    }
}

/// One bulk Spotlight query for every item under `root` with a last-used date, added to `spot`.
/// Returns how many items had one; 0 means Spotlight has nothing for this root (off or not indexed).
///
/// Uses the CoreServices `MDQuery` API directly: `mdfind` can only print paths, not dates,
/// and asking for each file's date separately is far too slow.
#[cfg(target_os = "macos")]
pub fn spotlight(root: &str, spot: &mut Spot) -> usize {
    use std::ffi::c_void;
    type Ref = *const c_void;
    #[repr(C)]
    struct ArrayCallBacks {
        version: isize,
        retain: Ref,
        release: Ref,
        copy_description: Ref,
        equal: Ref,
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        static kCFTypeArrayCallBacks: ArrayCallBacks;
        fn CFStringCreateWithBytes(alloc: Ref, bytes: *const u8, len: isize, enc: u32, external: u8) -> Ref;
        fn CFArrayCreate(alloc: Ref, values: *const Ref, n: isize, cb: *const ArrayCallBacks) -> Ref;
        fn CFRelease(cf: Ref);
        fn CFGetTypeID(cf: Ref) -> usize;
        fn CFStringGetTypeID() -> usize;
        fn CFDateGetTypeID() -> usize;
        fn CFStringGetLength(s: Ref) -> isize;
        fn CFStringGetMaximumSizeForEncoding(len: isize, enc: u32) -> isize;
        fn CFStringGetCString(s: Ref, buf: *mut u8, size: isize, enc: u32) -> u8;
        fn CFDateGetAbsoluteTime(d: Ref) -> f64;
    }
    #[link(name = "CoreServices", kind = "framework")]
    unsafe extern "C" {
        static kMDItemPath: Ref;
        static kMDItemLastUsedDate: Ref;
        fn MDQueryCreate(alloc: Ref, query: Ref, value_attrs: Ref, sort_attrs: Ref) -> Ref;
        fn MDQuerySetSearchScope(q: Ref, scope: Ref, options: u32);
        fn MDQueryExecute(q: Ref, flags: usize) -> u8;
        fn MDQueryGetResultCount(q: Ref) -> isize;
        fn MDQueryGetResultAtIndex(q: Ref, i: isize) -> Ref;
        fn MDQueryGetAttributeValueOfResultAtIndex(q: Ref, name: Ref, i: isize) -> Ref;
        fn MDItemCopyAttribute(item: Ref, name: Ref) -> Ref;
    }
    const UTF8: u32 = 0x0800_0100;
    const SYNCHRONOUS: usize = 1;
    /// CFAbsoluteTime counts from 2001-01-01.
    const CF_EPOCH: i64 = 978_307_200;

    unsafe fn cfstr(s: &str) -> Ref {
        unsafe { CFStringCreateWithBytes(std::ptr::null(), s.as_ptr(), s.len() as isize, UTF8, 0) }
    }
    unsafe fn to_string(s: Ref) -> Option<String> {
        unsafe {
            if s.is_null() || CFGetTypeID(s) != CFStringGetTypeID() {
                return None;
            }
            let cap = CFStringGetMaximumSizeForEncoding(CFStringGetLength(s), UTF8) + 1;
            let mut buf = vec![0u8; cap.max(1) as usize];
            if CFStringGetCString(s, buf.as_mut_ptr(), cap, UTF8) == 0 {
                return None;
            }
            let len = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
            buf.truncate(len);
            String::from_utf8(buf).ok()
        }
    }

    let mut added = 0;
    unsafe {
        let text = cfstr("kMDItemLastUsedDate == *");
        let attrs = [kMDItemPath, kMDItemLastUsedDate];
        let attr_list = CFArrayCreate(std::ptr::null(), attrs.as_ptr(), 2, &kCFTypeArrayCallBacks);
        let q = MDQueryCreate(std::ptr::null(), text, attr_list, std::ptr::null());
        CFRelease(text);
        CFRelease(attr_list);
        if q.is_null() {
            return 0;
        }
        let scope_dir = cfstr(root);
        let scope = CFArrayCreate(std::ptr::null(), &scope_dir, 1, &kCFTypeArrayCallBacks);
        MDQuerySetSearchScope(q, scope, 0);
        CFRelease(scope);
        CFRelease(scope_dir);
        if MDQueryExecute(q, SYNCHRONOUS) != 0 {
            for i in 0..MDQueryGetResultCount(q) {
                let date = MDQueryGetAttributeValueOfResultAtIndex(q, kMDItemLastUsedDate, i);
                if date.is_null() || CFGetTypeID(date) != CFDateGetTypeID() {
                    continue;
                }
                let t = CF_EPOCH + CFDateGetAbsoluteTime(date) as i64;
                let path = match to_string(MDQueryGetAttributeValueOfResultAtIndex(q, kMDItemPath, i)) {
                    Some(p) => Some(p),
                    None => {
                        let item = MDQueryGetResultAtIndex(q, i);
                        let p = if item.is_null() { std::ptr::null() } else { MDItemCopyAttribute(item, kMDItemPath) };
                        let s = to_string(p);
                        if !p.is_null() {
                            CFRelease(p);
                        }
                        s
                    }
                };
                if let Some(p) = path {
                    spot.insert(&p, t);
                    added += 1;
                }
            }
        }
        CFRelease(q);
    }
    added
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ntfs_setting_values() {
        assert_eq!(ntfs_trust(Some(0x8000_0000)), (Trust::Reliable, "ntfs-on"));
        assert_eq!(ntfs_trust(Some(0x8000_0001)), (Trust::Unavailable, "ntfs-off"));
        assert_eq!(ntfs_trust(Some(0x8000_0002)), (Trust::Partial, "ntfs-system"));
        assert_eq!(ntfs_trust(Some(0x8000_0003)), (Trust::Unavailable, "ntfs-off"));
        // Older Windows: plain 0 and 1.
        assert_eq!(ntfs_trust(Some(0)).0, Trust::Reliable);
        assert_eq!(ntfs_trust(Some(1)).0, Trust::Unavailable);
        assert_eq!(ntfs_trust(None).0, Trust::Partial);
    }

    const MOUNTINFO: &str = "\
22 1 8:2 / / rw,relatime shared:1 - ext4 /dev/sda2 rw
23 22 0:21 / /proc rw,nosuid,nodev,noexec,relatime shared:12 - proc proc rw
30 22 8:3 / /home rw,noatime shared:2 - ext4 /dev/sda3 rw
31 22 8:4 / /mnt/My\\040Disk rw shared:3 - ext4 /dev/sda4 rw
32 30 8:5 / /home/alex/fast rw,nosuid,relatime shared:4 - xfs /dev/sda5 rw
";

    #[test]
    fn mount_options() {
        assert_eq!(mount_trust(MOUNTINFO, "/"), (Trust::Reliable, "relatime"));
        assert_eq!(mount_trust(MOUNTINFO, "/usr/share"), (Trust::Reliable, "relatime"));
        assert_eq!(mount_trust(MOUNTINFO, "/home"), (Trust::Unavailable, "noatime"));
        assert_eq!(mount_trust(MOUNTINFO, "/home/alex/docs"), (Trust::Unavailable, "noatime"));
        assert_eq!(mount_trust(MOUNTINFO, "/home/alex/fast/x"), (Trust::Reliable, "relatime"));
        // "/homework" is not under "/home".
        assert_eq!(mount_trust(MOUNTINFO, "/homework"), (Trust::Reliable, "relatime"));
        assert_eq!(mount_trust(MOUNTINFO, "/mnt/My Disk/a"), (Trust::Reliable, "strictatime"));
        assert_eq!(mount_trust("", "/").0, Trust::Partial);
        // A later mount over the same point wins.
        let over = format!("{MOUNTINFO}40 22 8:6 / /home rw,relatime - ext4 /dev/sda6 rw\n");
        assert_eq!(mount_trust(&over, "/home/a"), (Trust::Reliable, "relatime"));
    }

    fn tally(files: u64, known: u64, opened: u64) -> Tally {
        Tally { files, known, opened, ..Default::default() }
    }

    #[test]
    fn trust_from_files() {
        let on = (Trust::Reliable, "ntfs-on");
        assert_eq!(decide("C:\\", on, &tally(5000, 5000, 900), true).kind, Trust::Reliable);
        // Setting says on, but almost nothing was ever opened after it was written: effectively off.
        let d = decide("C:\\", on, &tally(5000, 5000, 3), true);
        assert_eq!((d.kind, &*d.reason), (Trust::Unavailable, "no-opens"));
        // Too few files to judge, or a platform where the check doesn't apply.
        assert_eq!(decide("C:\\", on, &tally(50, 50, 0), true).kind, Trust::Reliable);
        assert_eq!(decide("/", (Trust::Reliable, "relatime"), &tally(5000, 5000, 0), false).kind, Trust::Reliable);
        // Low coverage (Spotlight dates only some files) is Partial, with the true share.
        let d = decide("/", (Trust::Reliable, "spotlight"), &tally(1000, 400, 400), false);
        assert_eq!(d.kind, Trust::Partial);
        assert!((d.coverage - 0.4).abs() < 1e-6);
        assert_eq!(decide("/", (Trust::Unavailable, "noatime"), &tally(10, 10, 10), false).kind, Trust::Unavailable);
    }

    #[test]
    fn tally_counts() {
        let mut t = Tally::default();
        t.count(2_000, 1_000, 500, 0, 1, 10); // opened after write
        t.count(1_000, 1_000, 1_000, 2, 1, 20); // never opened since written
        t.count(0, 1_000, 0, 5, 3, 30); // unknown
        assert_eq!((t.files, t.known, t.opened), (3, 2, 1));
        assert_eq!(t.age_cat[2][1], 20);
        let mut u = Tally::default();
        u.add(&t);
        u.add(&t);
        assert_eq!((u.files, u.age_cat[5][3]), (6, 60));
    }

    #[test]
    fn spotlight_join() {
        let mut s = Spot::default();
        s.insert("/Users/a/Documents/report.pdf", 100);
        s.insert("/rootfile", 50);
        s.insert("/Applications/Safari.app", 300);
        s.insert("/Applications/Tools/Big.app", 200);
        assert_eq!(s.dir("/Users/a/Documents").and_then(|m| m.get("report.pdf")), Some(&100));
        assert_eq!(s.dir("/Users/a/Documents/").and_then(|m| m.get("report.pdf")), Some(&100));
        assert_eq!(s.dir("/").and_then(|m| m.get("rootfile")), Some(&50));
        assert_eq!(s.bundle_date("/Applications/Safari.app/Contents/MacOS"), 300);
        assert_eq!(s.bundle_date("/Applications/Safari.app"), 300);
        assert_eq!(s.bundle_date("/Applications/Tools/Big.app/Contents"), 200);
        assert_eq!(s.bundle_date("/Applications/Tools"), 0);
        assert_eq!(s.bundle_date("/Users/a/Documents"), 0);
    }

    /// A folder with a few files in it, in a fresh directory under the system temp folder.
    fn temp_tree(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("superblock-opened-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("a.txt"), vec![1u8; 1000]).unwrap();
        std::fs::write(dir.join("sub").join("b.txt"), vec![1u8; 3000]).unwrap();
        dir
    }

    #[test]
    fn scan_fills_last_opened_and_remove_subtracts_it() {
        use crate::scan::{self, Progress};
        let dir = temp_tree("fill");
        let root = dir.to_string_lossy().to_string();
        let mut s = scan::run(std::slice::from_ref(&root), &[], &Progress::new());
        let total = s.nodes[0].size;
        assert_eq!(total, 4000);
        // Fresh files: opened this week, and never earlier than last modified.
        assert_eq!(s.nodes[0].used_age.iter().sum::<u64>(), total);
        assert!(s.nodes[0].newest_used >= s.nodes[0].newest);
        assert_eq!(s.used_sources.len(), 1);
        let sub = s.nodes.iter().position(|n| n.name == "sub").unwrap() as u32;
        let sub_size = s.nodes[sub as usize].size;
        let sub_used = s.nodes[sub as usize].used_age.iter().sum::<u64>();
        assert_eq!(sub_used, sub_size);
        s.remove(sub);
        assert_eq!(s.nodes[0].used_age.iter().sum::<u64>(), total - sub_size);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Scanning only lists and stats files; it must never read one, which would move atime.
    #[cfg(unix)]
    #[test]
    fn scanning_does_not_change_atime() {
        use crate::scan::{self, Progress};
        use std::os::unix::fs::MetadataExt;
        let dir = temp_tree("atime");
        let file = dir.join("a.txt");
        // An old atime that any read would replace (relatime updates it when older than mtime).
        let old = std::fs::File::options().write(true).open(&file).unwrap();
        old.set_times(std::fs::FileTimes::new().set_accessed(std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000))).unwrap();
        drop(old);
        let before = std::fs::metadata(&file).unwrap().atime();
        let root = dir.to_string_lossy().to_string();
        let s = scan::run(std::slice::from_ref(&root), &[], &Progress::new());
        assert_eq!(s.nodes[0].size, 4000);
        assert_eq!(std::fs::metadata(&file).unwrap().atime(), before);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
