# Concepts

Every number in Superblock comes from one scan. This page defines what the app counts and how each derived figure is worked out. The short canonical definitions are in [CONTEXT.md](../CONTEXT.md).

## Scan and scan target

A **scan** walks a **scan target** once and builds a tree of every folder in it with sizes, file counts, file types and ages. All five tabs read from that one tree. Nothing is re-read from disk until you rescan.

A scan target is one of:

| Target | What it covers |
|---|---|
| A drive (`C:`, `/`, `/Volumes/Data`) | Everything on that drive |
| **All drives** | Every drive at once, except optical drives. The drives sit one level below a synthetic "All drives" root, so each drive acts like a top-level folder |
| A folder | One folder and everything inside it, picked with **Scan a folder…** |

Each target remembers its own [skip list](scanning.md#skipping-folders), its own last scan time, and its own [history](tabs/growth.md). Scanning `C:` and scanning **All drives** are separate histories, even though the second includes `C:`.

## Size

- **Size** of a folder is the total of every file anywhere inside it, at any depth. This is the logical file size (what Explorer calls *Size*), not the space allocated on disk.
- **Directly inside**, also called **own size**, is the total of the files sitting in that folder itself, not in any subfolder.
- **Scanned** is the size of the whole scan target.

Folders contribute nothing by themselves. An empty folder has size 0.

All sizes use binary units: 1 KB = 1,024 bytes, 1 MB = 1,024 KB, and so on, which matches Windows Explorer. Numbers show at most one decimal (`231.4 GB`) and never use exponent notation.

## Depth

Depth counts levels below the scan target. The target is depth 0, its direct subfolders are depth 1, and so on. In an **All drives** scan the drives are at depth 1, so ranked lists that begin at depth 1 skip the drives themselves when that would be pointless (see [Folders](tabs/folders.md#all-drives-scans)).

## File types (categories)

Every file falls into one of nine **categories** by its extension. The colour of each category is fixed and the same everywhere in the app.

| Category | Examples |
|---|---|
| Video | `mp4 mkv mov avi webm m2ts braw r3d prproj` |
| Apps & games | `exe dll sys msi pak bundle assets bin dat uasset gguf safetensors onnx` |
| Images & 3D | `jpg png heic raw cr3 nef dng psd svg exr blend fbx obj dds` |
| Archives & disks | `zip rar 7z tar gz iso img vhdx vmdk qcow2 wim dmg whl` |
| Audio | `mp3 wav flac aac ogg opus m4a mid als flp wem bnk` |
| Documents | `pdf docx xlsx pptx txt md epub csv pst ost eml` |
| Code & data | `rs js ts py java c cpp cs go html css json yaml sql sqlite db pdb rlib wasm lock` |
| Cache, temp & logs | `tmp log etl dmp bak old cache crdownload part evtx edb` |
| Other | Everything else, including files with no extension |

Matching ignores letter case. A file's category depends only on its extension, never its contents or folder: `game.bin` counts as Apps & games even in your Documents folder.

You can switch categories off in the [legends](interface.md#legends-that-switch-categories-off). Hidden categories drop out of every chart and total that is split by type.

## Age and last modified

Every file has a **last modified** time: the last time its contents were written. This is the time every age figure uses unless you switch the [Age tab](tabs/age.md) to *Last opened* (see [Last opened](#last-opened) below).

Files fall into six **age buckets** by days since their last write:

| Bucket | Age |
|---|---|
| This week | under 7 days |
| This month | 7 to 29 days |
| Last 6 months | 30 to 181 days |
| Last year | 182 to 364 days |
| 1–3 years | 365 days to just under 3 years |
| Over 3 years | 3 years or more |

The age colours run from dark blue (new) to pale blue (old). On the dark background the oldest data is the brightest, because old data is usually what you are looking for.

A folder's **last change inside** is the most recent last-modified time of any file anywhere inside it.

## Old files and folders not changed in a year

These two sound alike but answer different questions.

- **Old files** are files last changed over a year ago. The figure counts files, wherever they are. A busy folder like `Windows` or `Program Files` changes every day but still holds gigabytes of old files, because most of what's inside was installed once and never rewritten.
- A folder **not changed in a year** is a folder where *nothing anywhere inside* changed in the last year: its last change inside is over 365 days old. These folders are good candidates to archive or delete, because nothing is using them. (The code calls them *dormant*; the app never does.)

Those totals count only the outermost such folder. If `Projects\2019` was not changed in a year, its subfolders weren't either, but their bytes are counted once, under `2019`. The *number* of folders not changed in a year does count every one of them.

A folder with no files at all has no last change inside, so it is never counted here. Empty folders are counted separately.

## Last opened

A photo or a game is never rewritten, but you may open it every week. **Last opened** is the last time a file was opened, as your operating system recorded it. Superblock reads it from the same listing as everything else; it never opens a file to find out.

| System | Where it comes from | Trusted when |
|---|---|---|
| Windows | The drive's last access time | Windows is recording opens on that drive (see [Platforms](platforms.md#last-opened-per-system)) |
| macOS | Spotlight's *last used* date, one query per scanned folder | Spotlight has dates for the drive |
| Linux | The file's access time | The drive isn't mounted with `noatime` |

Each scanned drive is **Reliable**, **Partial** or **Unavailable**. *Partial* means some files have no recorded open; those fall back to their last modified time, and the app says "from N% of files". *Unavailable* drives are left out of every last-opened figure, with the reason shown. A file that was changed counts as opened at that moment, so *last opened* is never earlier than *last modified*.

A folder **not opened in a year** is one where nothing anywhere inside was opened for a year. Like [folders not changed in a year](#old-files-and-folders-not-changed-in-a-year), the byte total counts only the outermost one. It is a stronger sign than not changed: a folder can stay unchanged and still be used every day.

Opening something from Superblock (**Open**, **Show in Explorer**) does not change any of these times.

## Hotspots

A **hotspot** is a folder where the space actually lives, not just the parent of one big subfolder. A folder is a hotspot when both are true:

1. It holds at least 1/10,000 of everything scanned (so tiny folders don't flood the list).
2. No single subfolder holds half or more of its size.

Why: a plain "biggest folders" list is a chain of parents. `C:` is biggest, then `C:\Users`, then `C:\Users\you`, then `AppData`, each one big only because of the next. Hotspots skip that chain and stop at folders like `Camera`, `Backups` or `steamapps\common`, where the space is spread over many things inside.

The scan target itself is never a hotspot.

## Concentration

Concentration measures how few folders hold most of the bytes. Folders are sorted by their own size (files directly inside), biggest first, and the app finds the smallest share of folders that together hold 50%, 80%, 90% and 99% of all bytes. On a typical drive, well under 1% of folders hold half of everything.

## Bytes the scan can't see, and bytes counted twice

The drive's own *used* figure, from the operating system, rarely matches the scanned total exactly. The Overview shows the difference in one of two ways.

**Not visible to the scan** (*used* is bigger than *scanned*). Common causes:

- Folders the scan couldn't read, such as `System Volume Information`, other users' profiles, or `WindowsApps` without admin rights. The scan counts them as "not readable".
- System files outside normal folders: the page file, hibernation file, restore points, file-system metadata.
- Folders you chose to skip.
- Space allocated beyond each file's logical size (cluster slack).

**Counted more than once** (*scanned* is bigger than *used*). On Windows, system folders like `WinSxS` hard-link the same file into several places. Windows reports each link as a full file, so the scan adds it each time. On macOS and Linux the scanner recognises hard links and counts each file once, so this doesn't happen there.

## Cloud-only files

OneDrive, Dropbox and iCloud can keep a file in the cloud and leave only a placeholder on disk. On Windows, Superblock spots these through the file's *offline* and *recall on access* attributes. It counts them separately as **cloud-only files** and leaves them out of folder sizes, because they use no disk space. It never downloads them: reading attributes doesn't trigger a download.

## Download sources

Windows, macOS and some Linux downloaders write a small note on each downloaded file saying where it came from. Superblock can read that note (never the file itself) and add up your downloads by **download source**, the site (`github.com`) the file came from. Sites are grouped by their main domain, so `dl.google.com` and `drive.google.com` both count as `google.com`, and web addresses are shown without anything after the `?`.

It is off until you turn on **Find where downloads came from** in Settings. When it is on, the folder details panel shows **Downloaded from** for the files directly inside that folder (the first 5,000 of them), and **All download sources** can search the whole scan, skipping system folders like `Windows`, `Program Files`, `/usr` and `/System`. You can cancel that search at any time. Files with no note, drives that can't hold one (FAT and exFAT) and systems without file attributes show **Unknown source**. Superblock never guesses from a file name.

Results stay in memory with the scan. They are dropped when you move a folder to the Recycle Bin or Trash, and when you turn the setting off.

## Empty folders

A readable folder with no files and no subfolders. In a tree of nested empty folders, only the innermost ones count, because the others still contain a folder. Folders the scan couldn't read are never counted as empty.

## Growth

Each finished scan saves a **snapshot**: the size of every folder of 1 MB or more. Scanning the same target again compares the two snapshots. See [Growth](tabs/growth.md).
