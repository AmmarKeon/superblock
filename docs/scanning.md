# Scanning

## Choosing a target

| To scan | Do this |
|---|---|
| One drive | Click it in the sidebar or on the home screen, or <kbd>Ctrl</kbd>+<kbd>K</kbd> › *Scan C:* |
| Every drive | Click **All drives** (shown when you have two or more drives), or <kbd>Ctrl</kbd>+<kbd>K</kbd> › *Scan all drives* |
| One folder | **Scan a folder…**, then pick it |
| The same thing again | **Rescan** in the header, or <kbd>R</kbd> |

Each of these opens the [scan prompt](interface.md#scan-prompt) first, except **Rescan**, which reuses the target's current skip list directly, and a target already scanned this session, which opens straight away (below).

**All drives** includes fixed, removable, network and RAM drives, but not optical drives. Network drives can be slow to scan; if you don't want one included, scan drives one at a time or add its root to the skip list.

Only one scan runs at a time. Drive buttons are disabled while scanning.

## Skipping folders

Each target keeps its own list of folders to skip. Skipped folders aren't read at all, so they add nothing to any total and make the scan faster.

Ways to add to the list:

- **Add folders to skip** in the scan prompt (select several at once).
- **Skip in future scans** in the [right-click menu](actions.md) on any folder. The folder is added to the list of the target you're looking at, and a toast confirms it. The current results don't change until you rescan.

Remove an entry with its × in the scan prompt.

The list belongs to the target, not the folder. Skipping `D:\SteamLibrary` while looking at a `D:` scan doesn't skip it in an **All drives** scan; add it there too if you want.

Matching is exact on the full path, ignoring letter case on Windows. Skipping a folder skips everything inside it.

## What the scanner reads

For every folder it lists the entries and reads each one's name, size, last-modified time and attributes. It never opens or reads a file's contents, and never changes anything on disk. The only time Superblock reads contents is when you ask it to [find duplicates](tabs/duplicates.md), and then only to compare files.

On Windows it uses the fast directory-listing call (`FindFirstFileExW` with large fetches) on many threads at once. A 250 GB system drive with about 1.3 million files takes roughly 25 seconds the first time and around 12 seconds when the system has the folder data cached. Admin rights aren't needed.

## What the scanner skips

| Skipped | Why |
|---|---|
| Junctions, symbolic links and other reparse points to folders | Following them would count the same data twice, or loop forever |
| Folders on your skip list | You asked |
| Folders it isn't allowed to read | Counted as *not readable*; their size shows in the Overview as [not visible to the scan](concepts.md#bytes-the-scan-cant-see-and-bytes-counted-twice) |
| Cloud-only placeholders | Counted separately as [cloud-only files](concepts.md#cloud-only-files); they use no disk |
| Other file systems mounted inside (macOS, Linux) | A scan of `/` doesn't wander into `/proc`, `/sys`, `/dev`, network shares or other disks |
| Extra hard links to a file already counted (macOS, Linux) | Each file is counted once |

## Progress

While it runs, the scanning screen shows the folder being read, bytes found, files, folders, files per second, elapsed time, and the count of unreadable folders. Bytes found keeps rising until the end; there is no percent, because the total isn't known until everything has been listed.

## Cancelling

Press **Cancel** or <kbd>Esc</kbd>. The scan stops within a moment and its partial data is discarded. You go back to the previous results if there were any, otherwise to the home screen. A cancelled scan saves no snapshot and doesn't update the *last scan* time.

## When it finishes

- The tabs open on the last tab you used, inside the target's top level.
- A [snapshot](tabs/growth.md#how-history-is-stored) is saved for Growth.
- The target's *last scan* time, duration, file count and size are saved for the scan prompt.
- The drive list is refreshed, so free space in the sidebar is current.

## Scanned targets stay open until you close the app

Every scan you finish stays in memory for as long as the app is open. Scan `C:`, then `D:`, then click `C:` again: its results come back at once, exactly as they were, with no scan. The sidebar marks those targets with a small blue dot; hover one to see when it was scanned.

- **Results don't refresh themselves.** A target opened this way shows the disk as it was when it was scanned. Press **Rescan** (<kbd>R</kbd>) to update it, or use <kbd>Ctrl</kbd>+<kbd>K</kbd> › *Rescan C:* to rescan with a different skip list.
- **Closing the app forgets them.** Next time you open Superblock, every target needs a scan again. Nothing from a scan is written to a temporary folder or cache; it only ever lives in the app's memory, and closing the app frees it. The one exception is the small [Growth snapshot](tabs/growth.md#how-history-is-stored) each scan saves on purpose.
- **Each target is separate.** **All drives** and `C:` are kept apart, even though one includes the other. The Folders tab opens at the top level each time you switch.
- **Moving to the Recycle Bin** updates the target you're looking at. Any other kept target that includes that folder (its drive, **All drives**, or a folder inside it) is dropped from memory, so you can't open stale numbers; clicking it asks to scan again.
- **Memory**: a kept scan holds one entry per folder, not per file, so even a full drive with millions of files uses tens to a few hundred megabytes.

## Rescanning

Rescanning replaces the results completely. Folders you moved to the Recycle Bin are gone, new files show up, and Growth compares the new scan with the one before it. The Folders tab returns to the top level.

## Scan a folder versus a drive

Scanning a folder works like a drive, with three differences:

- The Overview has no free or disk-capacity figures, and no *not visible* or *counted more than once* figures, because those compare against a whole drive.
- The skip list and history belong to that exact folder path.
- The scan prompt shows no used or free space.
