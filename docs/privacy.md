# Privacy and local data

## Nothing leaves your computer

Superblock never connects to the internet. There's no update check, telemetry, crash reporting, analytics, account, web font or remote image.

This is enforced, not just promised. The app's content security policy allows only its own bundled files and its local bridge to the scanner:

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
font-src 'self'; img-src 'self' data:;
connect-src 'self' ipc: http://ipc.localhost
```

Even if code tried to reach a server, the window would block the request.

The scanner reads only names, sizes, times and attributes. It never opens or reads the contents of your files.

On macOS, last-opened dates come from Spotlight, which Superblock asks on your Mac with one local query per scanned folder. Nothing leaves the machine. On Windows and Linux the dates come from the same listing as everything else, and the only extra read is one Windows setting (`NtfsDisableLastAccessUpdate`) that says whether Windows records opens.

### Download sources

If you turn on **Find where downloads came from** in Settings, Superblock reads one more thing for the files it looks at: the note your system keeps on a downloaded file about the site it came from. It is metadata, not the file's contents, but it can show which sites you visit, so it is off until you turn it on.

- **Windows**: the `Zone.Identifier` stream of the file, at most 4 KB, read-only (`HostUrl`, `ReferrerUrl`, `ZoneId`).
- **macOS**: the `kMDItemWhereFroms` attribute, and if there is none, the app named in `com.apple.quarantine`.
- **Linux**: the `user.xdg.origin.url` and `user.xdg.referrer.url` attributes.

It only reads the files in a folder you open in the details panel, or the whole scan when you ask. The results stay in memory, are never written to history, settings or logs, and are forgotten when you turn the setting off or move the folder to the Recycle Bin or Trash. Lists show the site only. The full address is copied only when you pick **Copy download address**. Nothing is sent anywhere.
## Finding duplicates

There is one exception, and it only happens when you start it. The [Duplicates](tabs/duplicates.md) tab's **Find duplicates** reads the contents of files that might be duplicates, to compare them. A prompt says so first and shows how many files and bytes it would read.

- It reads only files that share a size with another file and are above the minimum size you chose: first the first and last 64 KB, then the whole file where those match.
- Files are opened read-only and never changed. On Linux the last-access time is left alone where the system allows it.
- Cloud-only files are never read, because that would download them.
- Contents are turned into a short fingerprint (a BLAKE3 hash) held in memory to compare files. Nothing is saved to disk, sent anywhere or kept after the app closes.

Scan results live only in the app's memory. Nothing is written to a temporary folder or cache while scanning, and closing the app frees everything. The only scan data saved to disk is the Growth history below.

## What is stored, and where

### Scan history

Snapshots for the [Growth](tabs/growth.md) tab: for each scan target, an index of past scans (date, total, files, folders) and the folder paths and sizes of the newest 30 scans, for folders of 1 MB or more.

| System | Folder |
|---|---|
| Windows | `%APPDATA%\app.superblock.desktop\snapshots` |
| macOS | `~/Library/Application Support/app.superblock.desktop/snapshots` |
| Linux | `~/.local/share/app.superblock.desktop/snapshots` |

Each target has its own subfolder. These files contain folder **paths**, which can include your user name and folder names. They stay on your disk.

### Settings

Saved in the app's local storage, inside its web view data folder (on Windows, `%LOCALAPPDATA%\app.superblock.desktop`). Keys start with `superblock:`:

| Setting | What it holds |
|---|---|
| `view` | Last tab |
| `rail-open` | Whether the sidebar is open |
| `folders-mode` | Folders **Show** mode |
| `hidden-widgets` | What the pencil switched off, per tab |
| `hidden-categories` | Categories switched off in legends |
| `exclude:<target>` | Skip list per target |
| `last-scan:<target>` | Last scan time, duration, files and size per target |

| `update-auto` | Whether **Check for updates automatically** is on |
| `update-last-check` | When the last update check succeeded |

### Clearing everything

Uninstall, then delete the `app.superblock.desktop` folders listed above.

## Updates

The updater is the one part of Superblock that uses the network, and it's separate from everything above: the scanner, your files and your scan data still never leave your computer.

- **What it contacts:** GitHub, for Superblock's release page (`github.com/AmmarKeon/superblock/releases`). It downloads a small `latest.json` that names the newest version, and the new version itself only when you click **Restart and update**.
- **What GitHub sees:** your IP address and the version of Superblock asking, like any download from GitHub. Nothing about your files, folders, scans or settings is sent.
- **When:** at startup, at most once a day, and whenever you choose **Check for updates**.
- **The switch:** **Settings › Updates › Check for updates automatically**. Turned off, Superblock never checks on its own; **Check for updates** still works when you click it.

The request is made by the app's native side, not by the window, so the content security policy above stays exactly as it is.

## What the installer does

On Windows, the installer copies the app, adds Start menu and desktop shortcuts, and registers an uninstaller. It adds no services, scheduled tasks, startup entries or browser extensions. The app runs only when you open it.

## Permissions the app uses

| Ability | Used for |
|---|---|
| Read folder listings | Scanning |
| Open a path in your file manager | **Open**, **Show in Explorer / Finder** |
| Folder picker | **Scan a folder…**, **Add folders to skip** |
| Move to Recycle Bin / Trash | **Move to Recycle Bin…**, only after you confirm |
| Clipboard write | **Copy path**, **Copy name** |
| Its own data folder | History |
| Restart itself | Relaunching after an update you chose to install |

It never deletes anything permanently and never changes files. The app itself never asks for admin rights; only the Windows installer does, and only if you install for all users.

## The command line

The [`superblock` command](cli.md) has the same rules: no network, no reading file contents, no changes to files. It writes only two things: a Growth snapshot in the same history folder as the app (`superblock scan`, skipped with `--no-history`), and a scan file at the path you give to `--save`.
