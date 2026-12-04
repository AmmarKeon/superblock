# Troubleshooting

## Installing

### "Windows protected your PC"

The installer isn't code-signed yet, so SmartScreen warns about it. Click **More info**, then **Run anyway**.

### macOS says the app can't be opened

It isn't notarized by Apple yet. Right-click Superblock in Applications, choose **Open**, then **Open** again. You only need to do this once.

### The Linux AppImage doesn't start

Make it executable: `chmod +x Superblock-Linux.AppImage`. On some distributions AppImages also need `libfuse2`.

## Numbers that look wrong

### Scanned is less than the drive's used space

The difference shows on the Overview as **Not visible to the scan**. Usual causes, biggest first:

- **System files outside folders**: `pagefile.sys`, `hiberfil.sys`, `swapfile.sys`, System Restore points, the file system's own metadata. These alone are often 10–40 GB on Windows.
- **Folders the scan can't read**: other users' profiles, `System Volume Information`, `WindowsApps`. The Overview shows how many folders weren't readable.
- **Skipped folders** from your skip list.
- **Space allocated beyond each file's size**: many small files waste part of their last cluster.

### Scanned is more than the drive's used space

Windows hard links. System folders link the same file into several places; Windows reports each link and the scan adds each one. The Overview shows it as **Counted more than once**. It doesn't happen on macOS or Linux.

### Sizes differ from Explorer's "Size on disk"

Superblock uses each file's logical size (Explorer's *Size*). *Size on disk* rounds up to clusters and is smaller for compressed files. They're both correct; they measure different things.

### A folder is missing

- It may be on the target's skip list (the header says *N skipped*). Check the scan prompt.
- It may be a junction or symlink, which aren't followed.
- In Browse, you may be in the wrong folder; check the path bar.
- In ranked modes, a folder with value zero for the current list is left out (for example a folder that did change this year, under **Not changed in a year**).
- Hidden categories don't remove folders, only their segments.

### "Old files" is huge but nothing is "not changed in a year"

That's normal. Files written once, like installed programs, become old files, while something else in the same folder changes daily, so the folder was changed this year. See [Concepts](concepts.md#old-files-and-folders-not-changed-in-a-year).

### Growth says there's no earlier scan, but I scanned before

Growth compares scans of the *same target*. A `C:` scan and an **All drives** scan are different targets, and so are two different folder paths. Also, cancelled scans aren't saved.

## Actions

### Move to Recycle Bin fails

The dialog shows the system's message. Common reasons: a file inside is open in another program; you don't have permission; the folder is too big for the Recycle Bin; the drive has no Recycle Bin (network drives); the folder was already moved or deleted. Nothing is deleted when it fails.

### Free space didn't go up after moving to the Recycle Bin

Moving to the bin doesn't free space. Empty the Recycle Bin (or Trash), then rescan or check the sidebar.

### Open or Show in Explorer does nothing

The folder no longer exists, or its drive is disconnected. Rescan.

## Performance

### The scan is slow

- The first scan after starting the computer reads from disk; a second scan soon after is usually two to three times faster because the system caches folder data.
- Network drives are slow to list. Skip them, or scan local drives one at a time.
- Hard drives (spinning disks) are slower than SSDs for millions of small files.
- Antivirus software that inspects folder access can slow listing down.

### The app feels slow on a huge scan

Lists are capped (300 in ranked modes, 1,000 in Browse) to stay fast. Narrow down with **Depth** or **Search** instead of scrolling.

## Settings

### Reset the layout

Turn everything back on with the pencil, and press **Show all** in any legend. To reset everything, delete the app's data folder listed in [Privacy](privacy.md#what-is-stored-and-where).
