# The command line

`superblock` is Superblock without the window. It uses the same scanner as the app, so the numbers and the definitions (*hotspot*, *not changed in a year*, *old files*, the nine file types) are identical. It is built for scripts and for AI agents: scan once, then ask small, precise questions and read JSON.

- Windows, macOS and Linux. One small file (about 2 MB), no installer needed.
- Read-only. The one command that changes anything is `trash`, and it does nothing without `--confirm`.
- No network. The command line has no updater and never reads file contents.
- Prints JSON when its output is piped or captured, and an aligned table when it runs in a terminal. `--json` forces JSON.

## Install

Download `superblock-cli-<your system>` from the [latest release](https://github.com/AmmarKeon/superblock/releases/latest), unpack it, and put `superblock` somewhere on your PATH.

| System | File |
|---|---|
| Windows | `superblock-cli-Windows-x64.zip` |
| Mac with Apple Silicon | `superblock-cli-macOS-Apple-Silicon.tar.gz` |
| Mac with Intel | `superblock-cli-macOS-Intel.tar.gz` |
| Linux | `superblock-cli-Linux-x64.tar.gz` |

From source: `cargo build --release -p superblock-cli` in `src-tauri`; the program is `target/release/superblock`.

## Targets

Most commands take a **target**: a drive (`C:`, `/`), a folder, or `all` (every drive, scanned together). Without `--from`, the command scans the target now, answers, and keeps nothing. Scanning is the slow part: about the same time as in the app (tens of seconds for a 250 GB system drive).

To scan once and ask many times, save the scan and read it back with `--from`:

```
superblock scan C: --save c.sbscan      # scan once, write the scan to c.sbscan
superblock top    --from c.sbscan --rank dormant
superblock ls     --from c.sbscan "C:\Users\me"
superblock report --from c.sbscan
```

A saved scan answers in milliseconds and gives the same answers as scanning the target (apart from the `from` field). See [Saved scans](#saved-scans).

## Commands

| Command | What it does |
|---|---|
| `superblock drives` | Drives: root, label, file system, kind, size, free |
| `superblock scan <target>... [--skip <path>]... [--save <file>] [--no-history]` | Scan and print the summary. Several targets, or `all`, are scanned as one |
| `superblock top <target> [--mode hotspot\|all\|own] [--rank size\|dormant\|old\|files\|type:<type>] [--within <path>] [--depth N] [--min-size 1GB] [--search <text>]` | Rank folders |
| `superblock ls <path>` | One level of a folder, biggest first |
| `superblock show <path>` | One folder: totals, types, ages, last change inside, biggest subfolders |
| `superblock types <target>` | The nine types and the biggest extensions |
| `superblock age <target>` | Bytes by last change, folders not changed in a year, old files |
| `superblock growth <target>` | Change since the previous scan of this target |
| `superblock report <target>` | One compact overview for an AI agent |
| `superblock trash <path> [--confirm]` | Move to the Recycle Bin / Trash. Dry run without `--confirm` |
| `superblock schema` | The JSON Schema of every output |

Options on every command that reads a scan:

| Option | Meaning |
|---|---|
| `--from <file>` | Read a saved scan instead of scanning. Instead of a target, not as well as |
| `--skip <path>` | A folder the scan must not read (repeatable) |
| `--progress` | While scanning, print `{"files":…,"bytes":…,"elapsed_ms":…}` to **stderr** every 250 ms. stdout stays one clean document |
| `--json` | JSON even in a terminal |
| `--limit N` | Rows to print. Default 20; 0 means as many as there are |
| `--fields a,b` | Only these columns in each row, e.g. `--fields name,path,size` |

`ls` and `show` take a path. With `--from` the path is looked up in the saved scan; without it, the path is scanned.

`top` ranks (`--rank`):

| Rank | Ranked by |
|---|---|
| `size` (default) | Folder size |
| `dormant` | Size, only for folders not changed in a year (the outermost one of each) |
| `old` | Bytes of old files (last changed over a year ago) inside |
| `files` | File count |
| `type:video`, `type:apps`, `type:images`, `type:archives`, `type:audio`, `type:documents`, `type:code`, `type:cache`, `type:other` | Bytes of that type inside |

`--mode hotspot` lists only *hotspots*, `all` lists every folder (nested folders are listed too), `own` counts only the files directly inside each folder. The default is `hotspot` for `--rank size` and `all` for the other ranks.

Sizes for `--min-size` use the app's units: `500KB`, `1.5GB` (1 KB = 1,024 bytes).

## Output

Every JSON document starts with `"schema": 1`. Sizes are **bytes as integers**, times are **Unix seconds**, paths are absolute. Rows use the names the app's engine uses:

| Field | Meaning |
|---|---|
| `size` | Total bytes of every file inside, in any subfolder |
| `own_size` | Bytes of the files directly inside |
| `files`, `own_files`, `dirs` | Files anywhere inside, files directly inside, folders inside |
| `newest` | *Last change inside*: newest last-modified time of any file inside (0 when it holds no files) |
| `age[6]` | Bytes last changed: this week, this month, last 6 months, last year, 1–3 years, over 3 years |
| `cat[9]` | Bytes per type: video, apps & games, images & 3D, archives & disks, audio, documents, code & data, cache/temp/logs, other |
| `key` | The value the list was ranked by |
| `denied` | True when the scan was refused access ("not readable") |

Lists are small by default: `--limit 20`. No command prints a whole tree.

A scan, in a folder (output wrapped here for reading; the real output is one line):

```json
{"schema":1,"root":"C:\\Projects\\site","scanned_at":1796422855,"from":null,
 "roots":["C:\\Projects\\site"],"skip_list":[],"duration_ms":6,"scanned":2390638,
 "files":28,"dirs":2,"denied":0,"cloud_files":0,"cloud_bytes":0,"disk":null,
 "dormant_bytes":0,"dormant_folders":0,"old_bytes":0,"hotspots":2,"empty_folders":0,
 "saved":"C:\\Temp\\site.sbscan","history_saved":false,"growth":null}
```

A ranking with `--fields`:

```
$ superblock top --from site.sbscan --mode all --limit 2 --fields name,size,files
{"schema":1,"root":"C:\\Projects\\site","scanned_at":1796422855,"from":"C:\\Temp\\site.sbscan",
 "mode":"all","rank":"size","within":null,"matched":3,"matched_key_sum":4718042,
 "rows":[{"name":"C:\\Projects\\site","size":2390638,"files":28},{"name":"media","size":2306245,"files":11}]}
```

In a terminal the same command prints a table with sizes like the app (`231.4 GB`, one decimal, no exponents).

### `report`: the one-call answer

`superblock report C:` prints one JSON document of about 1,000 to 1,500 tokens (about 3.5 KB for a 250 GB system drive):

- `disk`: drive `total`, `used`, `free`, `not_visible` (used but not seen by the scan) and `counted_more_than_once`; `scanned`, `files`, `dirs`, `denied`
- `hotspots`: the top 10 hotspots (`path`, `size`)
- `dormant`: the top 10 folders not changed in a year (`path`, `size`, `newest`)
- `old`: the top 5 folders by bytes of old files (`path`, `old_bytes`, `size`)
- `categories` and `extensions` (top 10)
- `growth`: change since the previous scan of this target, when there is one
- `notes`: plain sentences computed from the figures, for example `"99% full: 228.8 GB used of 232.0 GB, 3.2 GB free"`, `"2 of 325,856 folders hold 50% of the bytes"`, `"Adobe is 3.5 GB and has not changed in a year"`

### Errors and exit codes

| Exit | Meaning | `error.code` |
|---|---|---|
| 0 | OK | |
| 1 | Anything else (including a scan file from a newer version) | `other`, `bad_file`, `newer_format` |
| 2 | Bad arguments | `bad_arguments` |
| 3 | Path not found | `not_found` |
| 4 | Permission denied on the target itself | `permission_denied` |
| 5 | Cancelled with Ctrl+C | `cancelled` |

With JSON output, the error goes to **stderr** as `{"error":{"code":"not_found","message":"…"}}`. Folders inside a scan that cannot be read are never an error: they are counted as *not readable* (`denied`) and never retried with elevated rights.

## Saved scans

`--save <file>` writes the scan to a file you choose, and nowhere else. The file holds the folder tree (folders, not files), so a full drive is a few MB. It starts with a small readable header (format version, scan time, roots, skip list, Superblock version), then the tree compressed with zstd. `--from` refuses a file written by a newer format with a clear message; run `scan` again with the current version.

## Growth history

`scan` adds a Growth snapshot to the same history folder as the desktop app, `app.superblock.desktop/snapshots` in your user data folder, so `superblock growth C:` compares with a scan made in the app and the other way round.

| System | Folder |
|---|---|
| Windows | `%APPDATA%\app.superblock.desktop` |
| macOS | `~/Library/Application Support/app.superblock.desktop` |
| Linux | `$XDG_DATA_HOME/app.superblock.desktop` (usually `~/.local/share/…`) |

Only `superblock scan` writes history. Add `--no-history` for a throwaway scan. Every other command only reads it. `--save` files are separate and only written where you say.

## Moving to the Recycle Bin

`superblock trash <path>` says what would move and exits. `superblock trash <path> --confirm` moves it to the Recycle Bin (Windows) or Trash (macOS, Linux), the same as the app's right-click action. It never deletes permanently and refuses a whole drive.

## The schema

`superblock schema` prints one JSON Schema per command (`drives`, `scan`, `top`, `ls`, `show`, `types`, `age`, `growth`, `report`, `trash`, `error`), generated from the same definitions the program prints. The field descriptions in it are the field documentation. The unit tests check every command's output against it, on Windows, macOS and Linux.

## For AI agents

Superblock is the tool to call instead of running `du`, `find` and `ls` over and over. The scan happens on the machine at native speed, and you read only the conclusion.

**Start here.** One call answers "what is using my space?":

```
superblock report C:
```

On macOS or Linux use a folder or `/`. Read `notes` first, then `hotspots`.

**Several questions in a row: scan once.**

```
superblock scan C: --save c.sbscan --no-history
superblock top --from c.sbscan --rank dormant --limit 10
superblock ls --from c.sbscan "C:\Users\me\AppData"
superblock show --from c.sbscan "C:\Users\me\AppData\Local\Docker"
```

Never rescan the same drive for each question.

**Which command answers which question**

| Question | Command |
|---|---|
| What is using my space? | `report <target>` |
| Which folders are the biggest? | `top <target>` (hotspots) or `top <target> --mode all` |
| What is in this folder? | `ls <path>` (one level) or `show <path>` (the whole picture) |
| What can I clean up? | `top --rank dormant`, `top --rank old`, `top --rank type:cache` |
| Which folders hold the videos, archives, code…? | `top --rank type:video` |
| What are the biggest files by type? | `types <target>` |
| What changed since last time? | `growth <target>` |
| How old is this data? | `age <target>` |
| Which drives are there? | `drives` |

**What the figures mean**

- `size`: all bytes inside a folder, in every subfolder. A folder's size includes its children, so do not add parent and child rows together.
- `own_size`: only the files directly inside the folder.
- **hotspot**: a folder that is big enough to matter (at least 1/10,000 of the scan) and where no single subfolder holds half its size. This is where the bytes actually live. Parents of a hotspot that is mostly one subfolder are not hotspots; the subfolder is.
- **not changed in a year** (`dormant` in field names): nothing anywhere inside the folder was modified for over a year. `dormant_bytes` counts only the outermost such folders, so nothing is counted twice.
- **old files** (`old_bytes`): files last modified over a year ago, wherever they are.
- `newest`: the last change inside a folder, Unix seconds.
- `age[6]`: bytes by time since last modified: this week, this month, last 6 months, last year, 1–3 years, over 3 years.
- `cat[9]`: bytes by type: video, apps & games, images & 3D, archives & disks, audio, documents, code & data, cache/temp/logs, other.
- `not_visible`: bytes the drive says it uses that the scan could not see (system files, unreadable folders, skipped folders, allocation overhead).
- `counted_more_than_once`: the reverse, from Windows hard links reported once per link.
- `denied`: folders the scan was refused access to. Their contents are not counted. Do not retry with elevated rights unless the user asks.
- `cloud_bytes`: cloud-only placeholders (OneDrive, Dropbox). They use no local space and are not in any size.
- `growth`: against the previous scan of the same target: `net`, `grew` (summed over folders that grew), `shrank`.

**Safety.** Every command except `trash` is read-only. Never run `trash --confirm` unless the user has said which folder to remove. Without `--confirm` it only reports. It moves to the Recycle Bin or Trash, never a permanent delete.

### A snippet for your project

Put this in your `AGENTS.md` or `CLAUDE.md` so your agent calls Superblock instead of `du`:

```markdown
## Disk space

To find what is using disk space, use `superblock` (https://github.com/AmmarKeon/superblock), not `du`, `find` or `ls`.

- `superblock report <drive-or-folder>` answers "what is using my space?" in one call. Read `notes` first.
- Asking several questions: `superblock scan <target> --save s.sbscan --no-history` once, then
  `superblock top|ls|show|types|age|growth --from s.sbscan`. Do not rescan.
- `top --rank dormant|old|type:cache` finds what can be cleaned up. Lists are short by default; use `--limit` and `--fields`.
- Output is JSON with sizes in bytes. Exit 3 means the path was not found, 4 permission denied.
- Everything is read-only. Never run `superblock trash --confirm` unless I name the folder.
```
