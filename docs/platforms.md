# Platforms

| System | Status | Packages |
|---|---|---|
| Windows 10 / 11, x64 | Tested by hand | `.exe` installer (NSIS), `.msi` |
| macOS 11 or later, Apple Silicon and Intel | Built and checked in CI; not yet tested by hand | `.dmg` |
| Linux x64 (Ubuntu 22.04+, Fedora 36+, Arch and similar) | Built and checked in CI; AppImage tested by hand, `.deb` and `.rpm` not yet | `.AppImage`, `.deb`, `.rpm` |

The interface, the tabs and the numbers work the same everywhere. What differs is how drives are found and listed.

## Duplicates on each system

| | Windows | macOS | Linux |
|---|---|---|---|
| Same file twice | Volume and 128-bit file ID | Device and inode | Device and inode |
| Copy-on-write clones | ReFS clones are rare and shown as duplicates | APFS clones share blocks and are detected (`getattrlist`, clone ID), grouped as *shares space* | Btrfs and XFS reflinks are not detected; removing such a copy frees less than shown |
| Cloud-only files | Offline and recall attributes: never read | Dataless files: never read | Not applicable |
| Reading without side effects | Read data and attributes only, sharing read, write and delete | Nothing special | `O_NOATIME` when you own the file, else the normal open |
| Spinning disk or SSD | Asked of the drive (seek-penalty query) | Each volume is treated as an SSD | Read from `/sys/block/*/queue/rotational` (a btrfs subvolume is treated as an SSD) |
| Recycle Bin | Recycle Bin | Trash | freedesktop Trash |

See the [Duplicates tab](tabs/duplicates.md).

## Windows

- **Drives**: every drive letter, with its label and kind (local, removable, network, RAM). Optical drives are hidden.
- **Listing**: `FindFirstFileExW` with basic info and large fetches, many folders in parallel.
- **Skipped**: junctions, symbolic links and other reparse points to folders.
- **Cloud files**: OneDrive and similar placeholders are recognised by their *offline* and *recall* attributes and counted separately.
- **Hard links**: Windows reports each link, so system folders like `WinSxS` can be counted more than once. The Overview shows this as *Counted more than once*.
- **Paths** are matched without regard to case (skip lists, targets).
- **Names**: the file manager is *Explorer*, the bin is the *Recycle Bin*, the modifier key is <kbd>Ctrl</kbd>.

## Last opened, per system

See [Last opened](concepts.md#last-opened) for what it means. How each system provides it, and how Superblock decides whether to trust it:

- **Windows**: the NTFS last access time from the same `FindFirstFileExW` listing, so scans take no longer. Superblock reads `NtfsDisableLastAccessUpdate` once: bit 0 set means updates are off (*Unavailable*), bit 1 set means Windows decides by itself (*Partial*: Windows turns updates on for small system drives and off for large ones), otherwise *Reliable*. Even when on, it is updated about once an hour and virus scanners or backups can touch it. So each drive is also checked: if almost no file shows an open after it was written, the drive is treated as *Unavailable*. FAT and exFAT drives keep a date and are *Reliable*.
- **macOS**: Spotlight's *last used* date, one bulk query per scanned folder joined to the tree by path (no per-file lookups). Files inside an app take the app's date. A volume Spotlight doesn't index is *Unavailable*; when it has dates for under 90% of files it is *Partial*. Not yet tested by hand.
- **Linux**: the file's access time from the same `stat`, trusted by the mount's options in `/proc/self/mountinfo`: `relatime` (the default) is good to the day, `strictatime` is exact, `noatime` is *Unavailable*. Scanning never reads a file, so it never changes an access time (a test checks this). Not yet tested by hand.

Not used: browser history, Windows Jump Lists, Recent Items, Prefetch, ShellBags, `recently-used.xbel`.

Download sources (off by default, see [Concepts](concepts.md#download-sources)): the `Zone.Identifier` stream of each file, read-only. Edge, Chrome, Firefox and Outlook write it; most command-line tools do not, and FAT and exFAT drives cannot hold it.

## macOS

- **Drives**: `/` and each volume under `/Volumes`.
- **Listing**: standard directory listing without following symlinks.
- **One file system per scan**: a scan never crosses into another mounted volume.
- **Hard links**: each file is counted once.
- **Download sources**: the `kMDItemWhereFroms` attribute (Safari, Chrome, Firefox, Mail, AirDrop), then the app in `com.apple.quarantine` when no address was recorded.
- **Privacy prompts**: macOS protects folders like Desktop, Documents, Downloads, Photos and Mail. The first scan may trigger prompts, or those folders may show as *not readable*. To scan everything, give Superblock **Full Disk Access** in System Settings › Privacy & Security.
- **Names**: *Finder*, *Trash*, <kbd>⌘</kbd>.

## Linux

- **Drives**: real file systems from `/proc/mounts` (ext4, btrfs, xfs, NTFS, exFAT and so on), one row per disk; pseudo file systems like `proc`, `sysfs`, `tmpfs` and `devtmpfs` are left out. `/boot`, `/efi` and anything under them (the EFI system partition) aren't listed: they hold boot files, not your data.
- **One file system per scan**: scanning `/` doesn't enter `/proc`, `/sys`, `/dev`, `/run`, network shares or other disks mounted inside.
- **btrfs subvolumes**: `/home`, `/var/log` and other subvolumes of the same disk are part of the scan, so scanning `/` counts them as folders inside it. Each subvolume is counted once, at the first place it's mounted: a second mount of the same subvolume, the subvolumes seen again through a top-level mount (such as `/mnt/btrfs/@home`) and unmounted snapshots (snapper, Docker) are skipped.
- **Hard links**: each file is counted once.
- **Download sources**: the `user.xdg.origin.url` and `user.xdg.referrer.url` attributes, written by Chromium and Chrome, `wget --xattr` and `curl --xattr`, not by Firefox. Filesystems without `user.*` attributes show *Unknown source*.
- **Permissions**: run as your user, folders owned by root (`/root`, parts of `/var`) are *not readable*. That's expected.
- **Trash** follows the freedesktop.org standard, so files appear in your desktop's Trash.
- **Names**: *file manager*, *Trash*, <kbd>Ctrl</kbd>.
- **Packages** include AppStream metadata, so software centres and the [AppImage catalog](https://appimage.github.io/Superblock/) show the description and screenshots.
- **Updates**: the AppImage carries update information for AppImageUpdate and Gear Lever (see [Getting started](getting-started.md#update)).

The Linux build needs WebKitGTK 4.1 and glibc 2.35 or newer (Ubuntu 22.04 and later, Fedora 36 and later, and current rolling distributions). The AppImage bundles what it can.

Tested by hand: the v1.0.0 AppImage on an Arch-based system (kernel 7.3, WebKitGTK 2.54) scans, ranks folders and shows every tab. The `.deb` and `.rpm` packages haven't been tried by hand yet.
