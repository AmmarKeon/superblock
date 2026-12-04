//! Saved scans: one scan written to a file the caller chose, so later commands can
//! answer from it (`--from`) without walking the disk again.
//!
//! Layout, all integers little-endian:
//!
//! ```text
//! "SBSCAN\0"            7 bytes, magic
//! format                u32, FORMAT below
//! header length         u32
//! header                JSON (Header), readable with any tool
//! body                  zstd(postcard(Scan)): the folder tree, no file names
//! ```

use crate::Fail;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::Path;
use superblock_core::scan::Scan;

const MAGIC: &[u8; 7] = b"SBSCAN\0";
/// Bump when the body changes shape. Older files keep loading if possible; newer ones are refused.
pub const FORMAT: u32 = 1;

/// What a saved scan file says about itself, before its folder tree.
#[derive(Serialize, Deserialize, JsonSchema, Clone, Debug, PartialEq)]
pub struct Header {
    /// File format version. This build reads format 1.
    pub format: u32,
    /// Version of Superblock that wrote the file.
    pub superblock: String,
    /// When the scan finished, Unix seconds.
    pub scanned_at: i64,
    pub duration_ms: u64,
    /// The scan target: a drive, a folder, or "All drives".
    pub root: String,
    /// The drives or folder actually walked.
    pub roots: Vec<String>,
    /// The skip list: folders the scan never read.
    pub skip_list: Vec<String>,
    /// Drive size when the scan ran, if the target was whole drives.
    pub disk_total: Option<u64>,
    /// Free space when the scan ran, if the target was whole drives.
    pub disk_free: Option<u64>,
    /// Number of folders in the tree.
    pub folders: u64,
}

pub fn save(path: &Path, header: &Header, scan: &Scan) -> Result<(), Fail> {
    let fail = |e: String| Fail::other(format!("Could not save the scan to {}: {e}", path.display()));
    let head = serde_json::to_vec(header).map_err(|e| fail(e.to_string()))?;
    let body = postcard::to_stdvec(scan).map_err(|e| fail(e.to_string()))?;
    let body = zstd::bulk::compress(&body, 6).map_err(|e| fail(e.to_string()))?;
    let mut out = Vec::with_capacity(15 + head.len() + body.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&FORMAT.to_le_bytes());
    out.extend_from_slice(&(head.len() as u32).to_le_bytes());
    out.extend_from_slice(&head);
    out.extend_from_slice(&body);
    let mut f = std::fs::File::create(path).map_err(|e| fail(e.to_string()))?;
    f.write_all(&out).map_err(|e| fail(e.to_string()))
}

pub fn load(path: &Path) -> Result<(Header, Scan), Fail> {
    let mut f = std::fs::File::open(path).map_err(|e| Fail::io(&path.display().to_string(), &e))?;
    let mut bytes = Vec::new();
    f.read_to_end(&mut bytes).map_err(|e| Fail::io(&path.display().to_string(), &e))?;
    let bad = || Fail::new("bad_file", 1, format!("{} is not a Superblock scan file (or it is damaged)", path.display()));
    if bytes.len() < 15 || &bytes[..7] != MAGIC {
        return Err(bad());
    }
    let format = u32::from_le_bytes(bytes[7..11].try_into().unwrap());
    if format > FORMAT {
        return Err(Fail::new(
            "newer_format",
            1,
            format!(
                "{} was saved by a newer Superblock (scan file format {format}); this version reads format {FORMAT}. Update superblock, or scan again with this version.",
                path.display()
            ),
        ));
    }
    let len = u32::from_le_bytes(bytes[11..15].try_into().unwrap()) as usize;
    let head = bytes.get(15..15 + len).ok_or_else(bad)?;
    let header: Header = serde_json::from_slice(head).map_err(|_| bad())?;
    let body = zstd::stream::decode_all(&bytes[15 + len..]).map_err(|_| bad())?;
    let scan: Scan = postcard::from_bytes(&body).map_err(|_| bad())?;
    if scan.nodes.is_empty() {
        return Err(bad());
    }
    Ok((header, scan))
}
