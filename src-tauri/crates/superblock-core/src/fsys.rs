//! Platform layer: list a directory, list drives, read free space.
//! Windows uses Win32 directly (fs_win.rs); macOS and Linux use std + statvfs (fs_unix.rs).

use serde::Serialize;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum EntryKind {
    File,
    Dir,
    /// A placeholder for a file that lives in the cloud and uses no local disk.
    Cloud,
    /// Symlinks, junctions, sockets: never followed or counted.
    Skip,
}

pub struct RawEntry {
    pub name: String,
    pub kind: EntryKind,
    pub size: u64,
    /// Last write time, seconds since the Unix epoch.
    pub mtime: i64,
    /// Last access time as the OS recorded it (Windows, Linux), seconds since the epoch; 0 = unknown.
    pub atime: i64,
    /// Creation time where the listing gives it for free (Windows); 0 = unknown.
    pub btime: i64,
    /// (device, inode) for files with more than one hard link, so they are counted once.
    pub hardlink: Option<(u64, u64)>,
    /// The file's identity on its volume: the 128-bit file ID on Windows (0 when the
    /// filesystem has none, such as FAT), the inode on macOS and Linux. Two names with
    /// the same ID on the same volume are hard links to one file.
    pub file_id: u128,
}

#[derive(Serialize, Clone)]
pub struct Drive {
    pub root: String,
    pub label: String,
    pub fs: String,
    pub kind: &'static str,
    pub total: u64,
    pub free: u64,
}

#[cfg(windows)]
pub use crate::fs_win::{Devices, disk_space, list_drives, list_entries};
#[cfg(unix)]
pub use crate::fs_unix::{Devices, disk_space, list_drives, list_entries};
// Used only by duplicate finding (dupes.rs), the one place file contents are read.
#[cfg(windows)]
pub use crate::fs_win::{clone_id, drive_profile, file_stamp, open_for_hash};
#[cfg(unix)]
pub use crate::fs_unix::{clone_id, drive_profile, file_stamp, open_for_hash};

/// Where a drive's data physically lives, so reads can be scheduled per disk.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DriveProfile {
    /// Volumes with the same key share one physical disk (partitions of one HDD).
    pub physical: String,
    /// Some(true) for a spinning disk, where parallel reads are slower than one at a time.
    pub rotational: Option<bool>,
}

/// Path separator for joining child paths.
#[cfg(windows)]
pub const SEP: char = '\\';
#[cfg(unix)]
pub const SEP: char = '/';

/// Exclusion matching: case-insensitive on Windows, exact elsewhere.
pub fn norm_key(path: &str) -> String {
    let p = path.trim_end_matches(['\\', '/']);
    if cfg!(windows) { p.to_lowercase() } else { p.to_string() }
}
