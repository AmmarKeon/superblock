//! Thin wrappers over the Win32 file APIs the scanner needs.
//!
//! Listing opens each directory once and asks `GetFileInformationByHandleEx` for
//! `FileIdExtdDirectoryInfo`: name, size, attributes, timestamps and the 128-bit
//! file ID for a whole buffer of entries per call, so no per-file `stat` is ever
//! needed. Filesystems without that class (FAT, exFAT, some network shares) fall
//! back to `FindFirstFileExW` in large-fetch mode, which returns the same fields
//! except the file ID.

use std::ffi::c_void;
use std::fs::File;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FileIdExtdDirectoryInfo, FindClose, FindExInfoBasic, FindExSearchNameMatch, FindFirstFileExW,
    FindNextFileW, GetDiskFreeSpaceExW, GetDriveTypeW, GetFileInformationByHandleEx, GetLogicalDrives,
    GetVolumeInformationW, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_NO_RECALL, FILE_FLAG_SEQUENTIAL_SCAN,
    FILE_ID_EXTD_DIR_INFO, FILE_LIST_DIRECTORY, FILE_READ_ATTRIBUTES, FILE_READ_DATA, FILE_SHARE_DELETE,
    FILE_SHARE_READ, FILE_SHARE_WRITE, FIND_FIRST_EX_LARGE_FETCH, IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS, OPEN_EXISTING,
    SYNCHRONIZE, WIN32_FIND_DATAW,
};
use windows_sys::Win32::System::IO::DeviceIoControl;
use windows_sys::Win32::System::Ioctl::{
    PropertyStandardQuery, StorageDeviceSeekPenaltyProperty, DEVICE_SEEK_PENALTY_DESCRIPTOR,
    IOCTL_STORAGE_QUERY_PROPERTY, STORAGE_PROPERTY_QUERY, VOLUME_DISK_EXTENTS,
};

use crate::fsys::{Drive, DriveProfile, EntryKind, RawEntry};

const ATTR_DIRECTORY: u32 = 0x10;
const ATTR_REPARSE_POINT: u32 = 0x400;
const ATTR_OFFLINE: u32 = 0x1000;
const ATTR_RECALL_ON_OPEN: u32 = 0x40000;
const ATTR_RECALL_ON_DATA_ACCESS: u32 = 0x400000;
const CLOUD_ATTRS: u32 = ATTR_OFFLINE | ATTR_RECALL_ON_DATA_ACCESS | ATTR_RECALL_ON_OPEN;

fn kind(attrs: u32) -> EntryKind {
    if attrs & ATTR_DIRECTORY != 0 {
        // Junctions and symlinks point elsewhere; following them double counts.
        if attrs & ATTR_REPARSE_POINT != 0 { EntryKind::Skip } else { EntryKind::Dir }
    } else if attrs & CLOUD_ATTRS != 0 {
        // OneDrive/Dropbox placeholders report a size but use no disk.
        EntryKind::Cloud
    } else {
        EntryKind::File
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// `\\?\` lets us walk paths longer than MAX_PATH.
fn long_path(path: &str) -> String {
    let mut p = String::with_capacity(path.len() + 6);
    if !path.starts_with(r"\\") {
        p.push_str(r"\\?\");
    }
    p.push_str(path);
    p
}

fn long_pattern(dir: &str) -> Vec<u16> {
    let mut p = long_path(dir);
    if !p.ends_with('\\') {
        p.push('\\');
    }
    p.push('*');
    wide(&p)
}

fn filetime_to_unix(lo: u32, hi: u32) -> i64 {
    let t = ((hi as u64) << 32) | lo as u64;
    if t == 0 {
        return 0;
    }
    (t as i64 - 116_444_736_000_000_000) / 10_000_000
}

fn is_dots(raw: &[u16]) -> bool {
    raw == [b'.' as u16] || raw == [b'.' as u16, b'.' as u16]
}

/// Closes a Win32 handle when dropped.
struct Handle(HANDLE);

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.0) };
    }
}

const ERROR_NO_MORE_FILES: u32 = 18;

enum IdListing {
    Done(Vec<RawEntry>),
    /// The directory could not be opened: the same error FindFirstFileExW would give.
    Denied(u32),
    /// The filesystem doesn't support the ID listing; use FindFirstFileExW instead.
    Unsupported,
}

/// Lists one directory through `FileIdExtdDirectoryInfo`, which also returns the file ID.
fn list_dir_ids(dir: &str) -> IdListing {
    let path = wide(&long_path(dir));
    let handle = unsafe {
        CreateFileW(
            path.as_ptr(),
            FILE_LIST_DIRECTORY | SYNCHRONIZE,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            std::ptr::null(),
            OPEN_EXISTING,
            // Required to open a directory. Without the backup privilege enabled it grants nothing extra.
            FILE_FLAG_BACKUP_SEMANTICS,
            std::ptr::null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return IdListing::Denied(unsafe { GetLastError() });
    }
    let handle = Handle(handle);
    // 64 KB, 8-byte aligned: the records hold i64 fields.
    let mut buf = vec![0u64; 8 * 1024];
    let mut out = Vec::with_capacity(32);
    loop {
        let ok = unsafe {
            GetFileInformationByHandleEx(handle.0, FileIdExtdDirectoryInfo, buf.as_mut_ptr() as *mut c_void, (buf.len() * 8) as u32)
        };
        if ok == 0 {
            if unsafe { GetLastError() } == ERROR_NO_MORE_FILES {
                break;
            }
            // Not supported here (FAT, exFAT, some shares), or a rare mid-listing
            // failure: the plain listing handles both and reports errors the usual way.
            return IdListing::Unsupported;
        }
        let base = buf.as_ptr() as *const u8;
        let mut offset = 0usize;
        loop {
            // SAFETY: the call wrote a chain of FILE_ID_EXTD_DIR_INFO records into `buf`,
            // each at an 8-byte aligned offset given by the previous NextEntryOffset.
            let info = unsafe { &*(base.add(offset) as *const FILE_ID_EXTD_DIR_INFO) };
            let name_len = info.FileNameLength as usize / 2;
            let name_ptr = std::ptr::addr_of!(info.FileName) as *const u16;
            let raw = unsafe { std::slice::from_raw_parts(name_ptr, name_len) };
            if !is_dots(raw) {
                let t = info.LastWriteTime as u64;
                let a = info.LastAccessTime as u64;
                let c = info.CreationTime as u64;
                out.push(RawEntry {
                    name: String::from_utf16_lossy(raw),
                    kind: kind(info.FileAttributes),
                    size: info.EndOfFile.max(0) as u64,
                    mtime: filetime_to_unix(t as u32, (t >> 32) as u32),
                    // Last opened (issue #6) and creation time, from the same record.
                    atime: filetime_to_unix(a as u32, (a >> 32) as u32),
                    btime: filetime_to_unix(c as u32, (c >> 32) as u32),
                    hardlink: None,
                    file_id: u128::from_le_bytes(info.FileId.Identifier),
                });
            }
            if info.NextEntryOffset == 0 {
                break;
            }
            offset += info.NextEntryOffset as usize;
        }
    }
    IdListing::Done(out)
}

/// Lists one directory. `Err` means we could not open it (usually access denied).
pub fn list_dir(dir: &str, _dev: u64) -> Result<Vec<RawEntry>, u32> {
    match list_dir_ids(dir) {
        IdListing::Done(v) => Ok(v),
        IdListing::Denied(code) => Err(code),
        IdListing::Unsupported => list_dir_find(dir),
    }
}

/// The plain listing, for filesystems without file IDs. `file_id` is 0 there.
fn list_dir_find(dir: &str) -> Result<Vec<RawEntry>, u32> {
    let pattern = long_pattern(dir);
    let mut data: WIN32_FIND_DATAW = unsafe { std::mem::zeroed() };
    let handle = unsafe {
        FindFirstFileExW(
            pattern.as_ptr(),
            FindExInfoBasic,
            &mut data as *mut _ as *mut c_void,
            FindExSearchNameMatch,
            std::ptr::null(),
            FIND_FIRST_EX_LARGE_FETCH,
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return Err(unsafe { GetLastError() });
    }
    let mut out = Vec::with_capacity(32);
    loop {
        let len = data.cFileName.iter().position(|&c| c == 0).unwrap_or(data.cFileName.len());
        let raw = &data.cFileName[..len];
        if !is_dots(raw) {
            out.push(RawEntry {
                name: String::from_utf16_lossy(raw),
                kind: kind(data.dwFileAttributes),
                size: ((data.nFileSizeHigh as u64) << 32) | data.nFileSizeLow as u64,
                mtime: filetime_to_unix(
                    data.ftLastWriteTime.dwLowDateTime,
                    data.ftLastWriteTime.dwHighDateTime,
                ),
                atime: filetime_to_unix(data.ftLastAccessTime.dwLowDateTime, data.ftLastAccessTime.dwHighDateTime),
                btime: filetime_to_unix(data.ftCreationTime.dwLowDateTime, data.ftCreationTime.dwHighDateTime),
                hardlink: None,
                file_id: 0,
            });
        }
        if unsafe { FindNextFileW(handle, &mut data) } == 0 {
            break;
        }
    }
    unsafe { FindClose(handle) };
    Ok(out)
}

/// Windows never needs to stop at a filesystem boundary inside a drive letter.
/// `Devices` exists so the scanner has one shape on every platform.
pub struct Devices;

impl Devices {
    pub fn new() -> Self {
        Self
    }
    pub fn device_of(&self, _path: &str) -> u64 {
        0
    }
    pub fn list_dir(&self, dir: &str, dev: u64) -> Result<Vec<RawEntry>, u32> {
        list_dir(dir, dev)
    }
}

impl Default for Devices {
    fn default() -> Self {
        Self::new()
    }
}

/// Lists one directory's direct entries without building a scan context.
pub fn list_entries(dir: &str) -> Result<Vec<RawEntry>, u32> {
    list_dir(dir, 0)
}

pub fn disk_space(root: &str) -> Option<(u64, u64)> {
    let w = wide(root);
    let (mut avail, mut total, mut free) = (0u64, 0u64, 0u64);
    let ok = unsafe { GetDiskFreeSpaceExW(w.as_ptr(), &mut avail, &mut total, &mut free) };
    (ok != 0).then_some((total, free))
}

pub fn list_drives() -> Vec<Drive> {
    let mask = unsafe { GetLogicalDrives() };
    let mut drives = Vec::new();
    for i in 0..26u32 {
        if mask & (1 << i) == 0 {
            continue;
        }
        let root = format!("{}:\\", (b'A' + i as u8) as char);
        let w = wide(&root);
        let kind = match unsafe { GetDriveTypeW(w.as_ptr()) } {
            2 => "removable",
            3 => "fixed",
            4 => "network",
            5 => "optical",
            6 => "ram",
            _ => continue,
        };
        let mut label = [0u16; 261];
        let mut fs = [0u16; 261];
        let ok = unsafe {
            GetVolumeInformationW(
                w.as_ptr(),
                label.as_mut_ptr(),
                label.len() as u32,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                fs.as_mut_ptr(),
                fs.len() as u32,
            )
        };
        if ok == 0 {
            continue; // empty card reader, unmounted optical drive, …
        }
        let s = |b: &[u16]| String::from_utf16_lossy(&b[..b.iter().position(|&c| c == 0).unwrap_or(0)]);
        let (total, free) = disk_space(&root).unwrap_or((0, 0));
        drives.push(Drive { root, label: s(&label), fs: s(&fs), kind, total, free });
    }
    drives
}

// ---------------------------------------------------------------------------
// Duplicate finding only (dupes.rs). The scanner itself never opens a file.

/// Size, last-write time (Unix seconds) and whether the file is a cloud placeholder,
/// read from the file's metadata without opening its contents.
pub fn file_stamp(path: &str) -> Option<(u64, i64, bool)> {
    let md = std::fs::symlink_metadata(path).ok()?;
    if !md.is_file() {
        return None;
    }
    let t = md.last_write_time();
    let cloud = md.file_attributes() & CLOUD_ATTRS != 0;
    Some((md.len(), filetime_to_unix(t as u32, (t >> 32) as u32), cloud))
}

/// Opens a file to read its contents for comparison: read data and attributes only,
/// sharing read, write and delete so nothing else is blocked, with a sequential-read
/// hint, and never recalling a cloud file's data from remote storage.
pub fn open_for_hash(path: &str) -> std::io::Result<File> {
    std::fs::OpenOptions::new()
        .access_mode(FILE_READ_DATA | FILE_READ_ATTRIBUTES | SYNCHRONIZE)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .custom_flags(FILE_FLAG_SEQUENTIAL_SCAN | FILE_FLAG_OPEN_NO_RECALL)
        .open(path)
}

/// Copy-on-write clone identity. ReFS block clones are rare and treated as duplicates.
pub fn clone_id(_path: &str) -> Option<u64> {
    None
}

/// Which physical disk a drive letter lives on, and whether it is a spinning disk.
pub fn drive_profile(root: &str) -> DriveProfile {
    let letter = root.as_bytes().first().filter(|c| c.is_ascii_alphabetic() && root.as_bytes().get(1) == Some(&b':'));
    let fallback = DriveProfile { physical: root.to_lowercase(), rotational: None };
    let Some(&letter) = letter else { return fallback };
    let dev = wide(&format!(r"\\.\{}:", letter as char));
    // No access rights needed: these two queries only read device properties.
    let h = unsafe {
        CreateFileW(dev.as_ptr(), 0, FILE_SHARE_READ | FILE_SHARE_WRITE, std::ptr::null(), OPEN_EXISTING, 0, std::ptr::null_mut())
    };
    if h == INVALID_HANDLE_VALUE {
        return fallback;
    }
    let h = Handle(h);
    let mut returned = 0u32;

    let query = STORAGE_PROPERTY_QUERY {
        PropertyId: StorageDeviceSeekPenaltyProperty,
        QueryType: PropertyStandardQuery,
        AdditionalParameters: [0],
    };
    let mut seek: DEVICE_SEEK_PENALTY_DESCRIPTOR = unsafe { std::mem::zeroed() };
    let ok = unsafe {
        DeviceIoControl(
            h.0,
            IOCTL_STORAGE_QUERY_PROPERTY,
            &query as *const _ as *const c_void,
            std::mem::size_of_val(&query) as u32,
            &mut seek as *mut _ as *mut c_void,
            std::mem::size_of_val(&seek) as u32,
            &mut returned,
            std::ptr::null_mut(),
        )
    };
    let rotational = (ok != 0).then_some(seek.IncursSeekPenalty != 0);

    // A volume spanning several disks (rare) uses the first disk as its key.
    let mut extents: VOLUME_DISK_EXTENTS = unsafe { std::mem::zeroed() };
    let ok = unsafe {
        DeviceIoControl(
            h.0,
            IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS,
            std::ptr::null(),
            0,
            &mut extents as *mut _ as *mut c_void,
            std::mem::size_of_val(&extents) as u32,
            &mut returned,
            std::ptr::null_mut(),
        )
    };
    // ERROR_MORE_DATA still fills the first extent.
    let physical = if ok != 0 || (returned as usize) >= std::mem::size_of_val(&extents) {
        format!("disk{}", extents.Extents[0].DiskNumber)
    } else {
        fallback.physical
    };
    DriveProfile { physical, rotational }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn id_listing_matches_std_and_finds_hard_links() {
        let dir = std::env::temp_dir().join(format!("superblock-fswin-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("a.bin"), vec![1u8; 5000]).unwrap();
        std::fs::write(dir.join("b.txt"), b"hello").unwrap();
        std::fs::hard_link(dir.join("a.bin"), dir.join("a-link.bin")).unwrap();
        let path = dir.to_string_lossy().into_owned();

        let IdListing::Done(ids) = list_dir_ids(&path) else { panic!("NTFS temp folder should support the ID listing") };
        let plain = list_dir_find(&path).unwrap();
        let by_name = |v: &[RawEntry]| v.iter().map(|e| (e.name.clone(), (e.size, e.mtime, e.kind == EntryKind::Dir))).collect::<HashMap<_, _>>();
        assert_eq!(by_name(&ids), by_name(&plain), "both listings agree on names, sizes, times and kinds");
        assert_eq!(ids.len(), 4, "no . or .. entries");

        let id = |n: &str| ids.iter().find(|e| e.name == n).unwrap().file_id;
        assert_ne!(id("a.bin"), 0);
        assert_eq!(id("a.bin"), id("a-link.bin"), "hard links share one file ID");
        assert_ne!(id("a.bin"), id("b.txt"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_folder_is_an_error() {
        assert!(list_dir(r"C:\definitely\not\here\superblock", 0).is_err());
    }
}
