//! macOS and Linux: std::fs for listing, statvfs for free space.

use crate::fsys::{Drive, EntryKind, RawEntry};
use std::ffi::CString;
use std::os::unix::fs::MetadataExt;

pub fn list_dir(dir: &str, dev: u64) -> Result<Vec<RawEntry>, u32> {
    let rd = std::fs::read_dir(dir).map_err(|e| e.raw_os_error().unwrap_or(1) as u32)?;
    let mut out = Vec::with_capacity(32);
    for entry in rd.flatten() {
        // symlink_metadata: never follow links.
        let Ok(md) = entry.path().symlink_metadata() else { continue };
        let ft = md.file_type();
        let kind = if ft.is_dir() {
            // Stay on one filesystem: /proc, /sys, network mounts and other disks are skipped.
            if dev != 0 && md.dev() != dev { EntryKind::Skip } else { EntryKind::Dir }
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

#[cfg(target_os = "linux")]
fn mounts() -> Vec<(String, String)> {
    let text = std::fs::read_to_string("/proc/mounts").unwrap_or_default();
    let mut seen = std::collections::HashSet::new();
    text.lines()
        .filter_map(|l| {
            let mut it = l.split_whitespace();
            let (dev, path, fs) = (it.next()?, it.next()?, it.next()?);
            let path = path.replace("\\040", " ");
            // One entry per device (bind mounts and btrfs subvolumes repeat it).
            (REAL_FS.contains(&fs) && seen.insert(dev.to_string())).then(|| (path, fs.to_string()))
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
