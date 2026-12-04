//! The Superblock engine: listing drives and folders, the parallel scanner, the
//! rankings and summaries, and Growth history. No GUI and no Tauri, so the desktop
//! app and the command line share exactly the same numbers.

#[cfg(unix)]
pub mod fs_unix;
#[cfg(windows)]
pub mod fs_win;
pub mod dupes;
pub mod fsys;
pub mod history;
pub mod opened;
pub mod query;
pub mod scan;
pub mod sources;
