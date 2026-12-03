//! macOS and Linux: std::fs for listing, statvfs for free space.

use crate::fsys::{Drive, EntryKind, RawEntry};
use std::ffi::CString;
use std::os::unix::fs::MetadataExt;

pub fn list_dir(dir: &str, dev: u64) -> Result<Vec<RawEntry>, u32> {
    let rd = std::fs::read_dir(dir).map_err(|e| e.raw_os_error().unwrap_or(1) as u32)?;
    #[cfg(target_os = "linux")]
    let table = stores().read();
    #[cfg(target_os = "linux")]
    let on_device = |d: u64| store_in(&table, d) == dev;
    #[cfg(not(target_os = "linux"))]
    let on_device = |d: u64| d == dev;
    let mut out = Vec::with_capacity(32);
    for entry in rd.flatten() {
        // symlink_metadata: never follow links.
        let Ok(md) = entry.path().symlink_metadata() else { continue };
        let ft = md.file_type();
        let kind = if ft.is_dir() {
            // Stay on one filesystem: /proc, /sys, network mounts and other disks are skipped.
            if dev != 0 && !on_device(md.dev()) { EntryKind::Skip } else { EntryKind::Dir }
        } else if ft.is_file() {
            EntryKind::File
        } else {
            EntryKind::Skip
        };
        out.push(RawEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            kind,
            size: md.len(),
            mtime: md.mtime(),
            hardlink: (ft.is_file() && md.nlink() > 1).then(|| (md.dev(), md.ino())),
        });
    }
    Ok(out)
}

pub fn device_of(path: &str) -> u64 {
    #[cfg(target_os = "linux")]
    {
        refresh_stores();
        store_in(&*stores().read(), std_dev(path))
    }
    #[cfg(not(target_os = "linux"))]
    {
        std_dev(path)
    }
}

fn std_dev(path: &str) -> u64 {
    std::fs::metadata(path).map(|m| m.dev()).unwrap_or(0)
}

pub fn disk_space(root: &str) -> Option<(u64, u64)> {
    let c = CString::new(root).ok()?;
    let mut st: libc::statvfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statvfs(c.as_ptr(), &mut st) } != 0 {
        return None;
    }
    let frsize = st.f_frsize as u64;
    Some((st.f_blocks as u64 * frsize, st.f_bavail as u64 * frsize))
}

/// Filesystems worth scanning. Everything else (proc, tmpfs, overlay, snap squashfs…) is noise.
const REAL_FS: &[&str] = &[
    "ext2", "ext3", "ext4", "btrfs", "xfs", "zfs", "f2fs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk", "apfs", "hfs", "jfs",
    "reiserfs", "bcachefs",
];

/// btrfs gives every subvolume its own `st_dev` even though they share one
/// backing filesystem, so comparing `st_dev` alone treats `/home` (a subvolume)
/// as a foreign disk and the scan of `/` never enters it. Group by the backing
/// device from mountinfo instead: a subvolume is part of the same disk, while a
/// real second disk (or `/boot/efi`, `/tmp`, `/proc`) still stops the walk.
#[cfg(target_os = "linux")]
fn store_key(major_minor: &str) -> u64 {
    let (major, minor) = major_minor.split_once(':').unwrap_or(("0", "0"));
    // The top bit keeps keys clear of raw st_dev values (unmapped filesystems).
    (1 << 63) | (major.parse::<u64>().unwrap_or(0) << 32) | minor.parse::<u64>().unwrap_or(0)
}

#[cfg(target_os = "linux")]
fn store_in(table: &std::collections::HashMap<u64, u64>, dev: u64) -> u64 {
    table.get(&dev).copied().unwrap_or(dev)
}

#[cfg(target_os = "linux")]
fn stores() -> &'static parking_lot::RwLock<std::collections::HashMap<u64, u64>> {
    static STORES: std::sync::OnceLock<parking_lot::RwLock<std::collections::HashMap<u64, u64>>> =
        std::sync::OnceLock::new();
    STORES.get_or_init(|| parking_lot::RwLock::new(std::collections::HashMap::new()))
}

/// mountinfo escapes space, tab, newline and backslash as `\040`, `\011`, `\012`, `\134`.
#[cfg(target_os = "linux")]
fn unescape_mountinfo(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars();
    while let Some(c) = it.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        let digits: String = it.by_ref().take(3).collect();
        match (digits.len(), u8::from_str_radix(&digits, 8)) {
            (3, Ok(b)) => out.push(b as char),
            _ => {
                out.push('\\');
                out.push_str(&digits);
            }
        }
    }
    out
}

/// Rebuild `st_dev -> backing device` from mountinfo. Runs once per scan (mounts
/// come and go), and only stats local filesystems so a dead network mount can't
/// hang the scan.
#[cfg(target_os = "linux")]
fn refresh_stores() {
    let mut table = std::collections::HashMap::new();
    if let Ok(text) = std::fs::read_to_string("/proc/self/mountinfo") {
        for line in text.lines() {
            let f: Vec<&str> = line.split_whitespace().collect();
            let Some(sep) = f.iter().position(|&s| s == "-") else { continue };
            let Some(fs) = f.get(sep + 1) else { continue };
            if f.len() < 5 || !REAL_FS.contains(fs) {
                continue;
            }
            if let Ok(md) = std::fs::metadata(unescape_mountinfo(f[4])) {
                table.insert(md.dev(), store_key(f[2]));
            }
        }
    }
    *stores().write() = table;
}

/// `/boot` and the EFI system partition are FAT boilerplate, not user data.
/// A size threshold would also hide a small SD card or USB stick, so exclude
/// the well-known system paths instead.
#[cfg(target_os = "linux")]
fn is_boot_mount(path: &str) -> bool {
    let p = path.trim_end_matches('/');
    p == "/boot" || p == "/efi" || p.starts_with("/boot/") || p.starts_with("/efi/")
}

#[cfg(target_os = "linux")]
fn mounts() -> Vec<(String, String)> {
    let text = std::fs::read_to_string("/proc/mounts").unwrap_or_default();
    let mut seen = std::collections::HashSet::new();
    text.lines()
        .filter_map(|l| {
            let mut it = l.split_whitespace();
            let (dev, path, fs) = (it.next()?, it.next()?, it.next()?);
            let path = path.replace("\\040", " ");
            // One row per backing device: subvolumes and bind mounts repeat it
            // and share its free space. Their contents are still walked (see
            // `store_key`), so `/home` shows up as a folder inside `/`.
            (REAL_FS.contains(&fs) && !is_boot_mount(&path) && seen.insert(dev.to_string()))
                .then(|| (path, fs.to_string()))
        })
        .collect()
}

#[cfg(target_os = "macos")]
fn mounts() -> Vec<(String, String)> {
    let mut out = vec![("/".to_string(), "apfs".to_string())];
    if let Ok(rd) = std::fs::read_dir("/Volumes") {
        for e in rd.flatten() {
            let p = e.path();
            // The boot volume also appears in /Volumes as a symlink to /.
            if p.symlink_metadata().map(|m| m.file_type().is_symlink()).unwrap_or(true) {
                continue;
            }
            out.push((p.to_string_lossy().into_owned(), "volume".to_string()));
        }
    }
    out
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
fn mounts() -> Vec<(String, String)> {
    vec![("/".to_string(), String::new())]
}

pub fn list_drives() -> Vec<Drive> {
    mounts()
        .into_iter()
        .filter_map(|(root, fs)| {
            let (total, free) = disk_space(&root)?;
            if total == 0 {
                return None;
            }
            let label = if root == "/" {
                String::new()
            } else {
                root.rsplit('/').next().unwrap_or_default().to_string()
            };
            let kind = if root == "/" || root.starts_with("/home") { "fixed" } else { "removable" };
            Some(Drive { root, label, fs, kind, total, free })
        })
        .collect()
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn backing_devices_get_distinct_keys() {
        assert_eq!(store_key("0:35"), store_key("0:35"));
        assert_ne!(store_key("0:35"), store_key("8:1"));
        assert_ne!(store_key("0:35"), store_key("259:5"));
        // The top bit keeps a key from ever colliding with a raw st_dev value.
        assert!(store_key("0:0") > 1 << 62);
    }

    #[test]
    fn subvolumes_share_a_store_and_other_disks_do_not() {
        // / and /home on btrfs: same backing device 0:35, different st_dev values.
        let mut table = std::collections::HashMap::new();
        table.insert(38u64, store_key("0:35"));
        table.insert(52u64, store_key("0:35"));
        table.insert(2049u64, store_key("8:1"));
        assert_eq!(store_in(&table, 38), store_in(&table, 52));
        assert_ne!(store_in(&table, 38), store_in(&table, 2049));
        // An unmapped st_dev stays itself: a filesystem we could not stat is
        // never merged into the scanned disk by accident.
        assert_eq!(store_in(&table, 77), 77);
    }

    #[test]
    fn efi_and_boot_partitions_are_not_drives() {
        assert!(is_boot_mount("/boot"));
        assert!(is_boot_mount("/boot/efi"));
        assert!(is_boot_mount("/boot/efi/"));
        assert!(is_boot_mount("/efi"));
        assert!(!is_boot_mount("/"));
        assert!(!is_boot_mount("/bootleg"));
        // No size threshold: a 16 GB card is a real drive even next to a 1 TB disk.
        assert!(!is_boot_mount("/run/media/ahmed/16GB-CARD"));
    }

    #[test]
    fn mountinfo_escapes_decode() {
        assert_eq!(unescape_mountinfo("/mnt/my\\040disk"), "/mnt/my disk");
        assert_eq!(unescape_mountinfo("/plain"), "/plain");
        assert_eq!(unescape_mountinfo("/back\\134slash"), "/back\\slash");
    }

    /// The regression: on btrfs, `/home` is a subvolume with its own `st_dev`,
    /// so scanning `/` used to skip it. Self-skipping on hosts where `/home` is
    /// not a subvolume of `/`.
    #[test]
    fn live_subvolume_is_walked_from_root() {
        fn backing(path: &str) -> Option<u64> {
            let text = std::fs::read_to_string("/proc/self/mountinfo").ok()?;
            text.lines().find_map(|l| {
                let f: Vec<&str> = l.split_whitespace().collect();
                (f.len() > 5 && unescape_mountinfo(f[4]) == path).then(|| store_key(f[2]))
            })
        }
        if backing("/") != backing("/home") || std_dev("/") == std_dev("/home") {
            return; // /home is not a btrfs subvolume of / here
        }
        let entries = list_dir("/", device_of("/")).expect("list /");
        let home = entries.iter().find(|e| e.name == "home").expect("/home listed");
        assert!(matches!(home.kind, EntryKind::Dir));
    }
}
