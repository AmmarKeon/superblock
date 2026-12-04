# Superblock

Superblock measures where disk space goes: it scans a drive, all drives or a folder, and ranks every folder by size, file type, age and change over time. This glossary fixes one name and one meaning for each term used in the app, the docs and the code.

**Plain words first.** Superblock is built for technical people, but every label should read as everyday English: "not changed in a year", not "dormant". Where a precise term is unavoidable (*hotspot*), the screen explains it in one short line. The code may use short identifiers (`dormant`, `cold`) but text a person reads uses the terms below.

## Scanning

**Scan**:
One complete walk of a scan target, producing a folder tree that every view reads from until the next scan.
_Avoid_: Index, crawl, analysis

**Scan target**:
What a scan covers: one drive, all drives, or one folder. Skip lists, last-scan details and history belong to a target.
_Avoid_: Root (when meaning the user's choice), location, source

**Drive**:
A mounted volume the system reports, such as `C:` or `/Volumes/Data`. Optical drives are not drives for Superblock.
_Avoid_: Disk, partition, volume

**All drives**:
The scan target made of every drive at once, with each drive as a top-level folder under one combined root.
_Avoid_: Full scan, everything, multi-drive

**Skip list**:
The folders a scan target never reads. Each target has its own.
_Avoid_: Exclusions, ignore list, blacklist

**Not readable**:
A folder the scan was refused access to. It counts toward *not visible to the scan*.
_Avoid_: Denied, inaccessible, errored

**Rescan**:
A new scan of the current scan target with its current skip list, without the prompt.
_Avoid_: Refresh, reload

**Session**:
The time from opening the app to closing it. Every scan finished in a session stays available until it ends, so returning to a scanned target needs no rescan.
_Avoid_: Cache (in UI text), memory, run

## Size

**Size**:
The total logical size of every file anywhere inside a folder.
_Avoid_: Size on disk, allocated size, weight

**Own size**:
The total size of the files sitting directly in a folder, not in its subfolders. Shown to users as *directly inside* or *files in this folder*.
_Avoid_: Local size, shallow size, loose files

**Scanned**:
The size of the whole scan target.
_Avoid_: Total used, disk usage

**Depth**:
How many levels a folder sits below the scan target; the target is depth 0. In an All drives scan, drives are depth 1.
_Avoid_: Level, nesting

**Not visible to the scan**:
Drive used space minus scanned: space held by system files, unreadable folders, skipped folders and allocation overhead.
_Avoid_: Hidden space, missing space, unaccounted

**Counted more than once**:
Scanned minus drive used space, caused by hard-linked files being reported once per link.
_Avoid_: Duplicates, double counting

**Cloud-only file**:
A placeholder for a file stored in the cloud that uses no local space. Counted apart from all sizes.
_Avoid_: Online-only, virtual file, stub

**Empty folder**:
A readable folder with no files and no subfolders.
_Avoid_: Blank folder, unused folder

## Ranking

**Hotspot**:
A folder holding at least one ten-thousandth of the scan where no single subfolder holds half its size: a place where bytes actually live rather than a parent of one big child.
_Avoid_: Big folder, heavy folder, culprit

**Browse**:
Moving through the folder tree one level at a time, biggest first, like a file manager. The default way of showing folders.
_Avoid_: Explore, navigate, drill down

**Rank by**:
The measure a folder list is ordered and drawn by: size, dormant size, old-file bytes, file count, or bytes of one category.
_Avoid_: Sort, order by, metric

**Concentration**:
How small a share of folders holds a given share of bytes, such as 0.2% of folders holding 50%.
_Avoid_: Pareto, distribution, inequality

## File types

**Category**:
One of nine fixed groups a file belongs to by its extension: Video, Apps & games, Images & 3D, Archives & disks, Audio, Documents, Code & data, Cache, temp & logs, and Other.
_Avoid_: Type (alone), kind, class, group

**Extension**:
The lower-cased text after the last dot of a file name, if any.
_Avoid_: Suffix, file type, format

**Hidden category**:
A category the user switched off in a legend; it drops out of everything split by category, without changing folder sizes or rankings.
_Avoid_: Filtered, excluded, muted

## Age

**Last modified**:
The last time a file's contents were written. The default time for every age figure; see **Last opened** for the other.
_Avoid_: Last used, last accessed, touched

**Age bucket**:
One of six ranges of time since last modified: this week, this month, last 6 months, last year, 1–3 years, over 3 years.
_Avoid_: Age band, period, bracket

**Last change inside**:
The most recent last-modified time of any file anywhere inside a folder.
_Avoid_: Newest change inside, folder modified time, last activity

**Old file**:
A file last modified over a year ago, whether or not anything near it is active.
_Avoid_: Stale file, cold file, unused file, untouched

**Unchanged folder**:
A folder where nothing anywhere inside was changed for over a year: its last change inside is over a year old. Shown as *not changed in a year*. Byte totals count only the outermost one. (In code: `dormant`.)
_Avoid_: Dormant, stale, inactive, untouched, abandoned

**Last opened**:
The last time a file was opened, as the operating system recorded it. Not every drive records it reliably; the app says when it can't be trusted. (Issue #6.)
_Avoid_: Last used, last accessed, touched

**Unopened folder**:
A folder where nothing inside was opened for over a year. Shown as *not opened in a year*.
_Avoid_: Unused, idle, abandoned

## Downloads and copies

**Download source**:
The website a file was downloaded from, as the operating system recorded it. Shown as the site name (`github.com`).
_Avoid_: Origin, URL, referrer

**Duplicate set**:
Files with exactly the same contents, wherever they are. One copy is kept; the rest are *extra copies*. Hard links and clones of one file are one copy, not a set. (Issue #8.)
_Avoid_: Clone (it means a copy-on-write clone here), copy on its own (ambiguous), redundant files

**Duplicate folder**:
A folder whose every file is in a duplicate set and that holds the same names and contents as another folder, subfolders included.
_Avoid_: Mirror, backup folder

**Shares space**:
Several names (hard links) or clones of one file that use the drive once. Not a duplicate: removing one frees nothing.
_Avoid_: Linked file, double count

**Space you could free**:
The bytes freed by keeping one copy of every duplicate set.
_Avoid_: Reclaimable, wasted space, savings

## History

**Snapshot**:
The saved sizes of a scan target's folders of 1 MB or more from one finished scan.
_Avoid_: Backup, save, record

**Growth**:
The comparison between a scan target's latest two snapshots: net change, bytes added, bytes freed, and which folders grew or shrank.
_Avoid_: Diff, delta (in UI text), trend

**Added** / **Freed**:
The total growth across folders that grew, and the total shrinkage across folders that shrank, between two snapshots.
_Avoid_: Gained/lost, increase/decrease

## Interface

**Tab**:
One of the five views of a scan: Overview, Folders, File types, Age, Growth.
_Avoid_: Page, screen, section

**Widget**:
One chart, number, table or list on a tab that the user can switch on or off with the pencil.
_Avoid_: Card, panel, block, tile

**Scan prompt**:
The confirmation shown before every scan except a rescan, showing the target's space and skip list.
_Avoid_: Scan dialog, confirm dialog, modal

**Folder menu**:
The right-click menu available on any folder anywhere in the app.
_Avoid_: Context menu (in docs), actions menu

**Move to Recycle Bin**:
Sending a folder to the system's Recycle Bin or Trash after confirmation, and removing it from the current results. Never a permanent delete.
_Avoid_: Delete, remove, erase
