# Duplicates tab

Key <kbd>6</kbd>. Files that are exactly the same, wherever they are in the scan, across every drive you scanned. For each set: how big one copy is, where every copy is, and how much space you would get back by keeping one.

Blocks (pencil): **Totals**, **Space you could free, by file type**, **Extra copies by drive**, **What each pair of drives shares**, **Duplicate folders**, **Duplicate sets**, **Files that share space**.

## This is the one step that reads file contents

A normal scan never opens a file. Proving that two files are identical means reading them, so finding duplicates is a **separate step you start**: **Find duplicates…** on this tab. Before it begins, a prompt says what happens:

> This reads the contents of files that might be duplicates, to compare them. Nothing leaves your computer.

It also shows how many files and how many bytes would be read at most, and a rough time. Files are opened read-only and are never changed. Cloud-only files (OneDrive, iCloud and similar) are left alone, because reading them would download them.

Nothing is read until you press **Find duplicates**. See [Privacy](../privacy.md#finding-duplicates).

## Before you run it

Choose the smallest file to compare: **64 KB, 1 MB, 10 MB or 100 MB** (default 1 MB). The figure below it reads like *About 41,000 files, 1.2 TB to compare, about 35 minutes at most*. It is an upper bound: it assumes every file that shares a size with another is read in full.

A scan only remembers files at or above the size chosen in **Settings › Duplicates** (default 1 MB), so a smaller minimum here needs a rescan after changing that setting. Remembering smaller files costs memory, one entry per file.

## How it finds them

Each step rules out files before the next, more expensive one:

1. **Same size.** Only files of equal size can be identical. On a typical disk this rules out most files without reading anything.
2. **Not the same file twice.** Hard links (several names for one file) and copy-on-write clones (APFS on macOS) share one copy on the drive already, so they are not duplicates. They are collapsed into one copy and listed under **Files that share space**.
3. **The first and last 64 KB.** Most look-alikes differ there.
4. **The whole file**, with BLAKE3. Files of the same size with the same hash are a duplicate set.

Reading is ordered per drive: one reader at a time on a spinning disk (parallel reads slow it down), several on an SSD, and different drives side by side. Six 1 TB drives therefore cost about as long as the slowest one, not the sum.

While it runs you see bytes read of bytes to read, the file being read, files a second, sets found so far, and a time remaining once the speed settles. **Cancel** stops at once and keeps every set already confirmed byte for byte; the result is labelled **Partial result**.

## Totals

| Figure | Meaning |
|---|---|
| Space you could free | For every set, (copies − 1) × size, added up: what keeping one copy of each would free |
| Duplicate files | Files in a duplicate set, and the number of sets |
| Duplicate folders | Folders that are an exact copy of another folder, and the space they would free |
| Share space already | Files with several names or clones. Removing one name frees nothing, so they are not counted above |

## Space you could free, by file type

The usual category colours and legend: click an item to switch that type off.

## Extra copies by drive, and what each pair shares

Which drives hold the extra copies. The table shows, for every pair of drives, the bytes of the sets that have a copy on both. A large number between `E:` and `G:` usually means one is a copy of the other. The diagonal is space freed by extra copies inside a single drive. Both only show when the scan covers more than one location.

## Duplicate folders

Whole folders where every file is in a duplicate set and the folder holds the same file names, sizes and contents as another folder, subfolders included (for example `G:\Backup\Photos` and `E:\Photos`). They are listed first because they are the quickest wins. Only the outermost match is shown. Right-click a folder for the normal folder menu.

A folder only counts when every file inside it was compared: a folder with small files below the minimum size, hard-linked names or cloud-only files is not listed as a duplicate folder, though its big files still appear in the sets.

## Duplicate sets

The main list, biggest saving first. Each row has the name, size per copy, number of copies and the space you could free. Open a row to see every location: drive, folder and when it was last changed.

- **Search** by name. **Filter** by file type, drive and minimum size.
- Right-click a copy: **Open file**, **Show in Explorer/Finder**, **Copy path**. Right-click the folder path in a row for the normal folder menu.

## Keep one, move the rest to the Recycle Bin

Select sets (or use **Keep one…** inside a set), pick which copy to keep, review the list, confirm.

- **Which copy to keep**: the newest, the oldest, the one with the shortest path, one on a chosen drive, or by hand for each set.
- The confirmation lists **every file that will move** and the total.
- **At least one copy of every file always stays.** The last remaining copy of a set is never moved.
- **Nothing is deleted for good.** Files go to the Recycle Bin / Trash. The space comes back when you empty it.
- Before moving, each file's size and last-modified time are checked against what was scanned. A file that changed is skipped and listed afterwards.
- A copy that also has other names (hard links) moves with all of its names; otherwise the space would not come back.
- Afterwards every tab updates without a rescan: the sets, the folder tree, file types, age and the Overview.

## Limits

- Hard links and APFS clones are recognised. Btrfs, XFS and ZFS reflinks are not: such copies still show as duplicates, but removing one frees less than shown.
- Files that changed between the scan and the search, or can't be read, are counted and skipped.
- The result belongs to the scan. Rescanning clears it.
