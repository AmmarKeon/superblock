# Superblock

Find out where your disk space went. Superblock scans one drive, all drives, or a folder, and ranks every folder from biggest to smallest. It then breaks the bytes down by file type, by age, and by how much they changed since your last scan.

It is a desktop app for Windows, macOS and Linux: a parallel Rust scanner with a React UI, built on [Tauri](https://tauri.app).

## What it shows

- **Folders**, ranked. Three ways to rank:
  - **Hotspots**: folders where the bytes actually live, meaning no single subfolder holds half of the folder. This skips the obvious `C:\` → `C:\Users` → `C:\Users\you` chain.
  - **All folders**: every folder by total size, nested ones included.
  - **Direct files**: only the files sitting directly in each folder.

  You can also rank by **dormant** (folders where nothing inside changed for a year), **old files** (bytes in files unchanged for a year, even inside busy folders), file count, or one file type. Filter by depth, search by name, and drill into any folder.
- **Overview**: how the drive splits between file types, space the scan cannot see, and free space. Also a monthly timeline of when files were last modified, how concentrated the bytes are, and bytes by folder depth.
- **File types**: categories by size or count, a log-log scatter of every extension, and a top-extensions table.
- **Age**: bytes by last change, a file-type × age heatmap, dormant folders, and the folders holding the most old files.
- **Growth**: every scan is saved locally. Scan the same place again and you see what grew, what shrank, and the size across scans.

Ways to use it:

- **Confirm before each scan.** Clicking a drive asks first, shows its size and how long the last scan took, and lets you choose folders to skip. Skipped folders are remembered per drive.
- **Right-click any folder, anywhere:** open it, show it in Explorer/Finder, copy its path or name, rank inside it, skip it in future scans, or move it to the Recycle Bin/Trash. Folders are never deleted permanently.
- **Click legend items** to switch file types on or off. Charts and totals recalculate from what is left.
- **Use the pencil** on each tab to choose which charts, numbers and tables that tab shows. The choice is saved on your computer.
- **Keyboard:** `Ctrl+K` / `⌘K` command menu (it also finds folders by name), `Ctrl+B` sidebar, `1`–`5` switch tabs, `R` rescan, `/` search.

## Supported systems

| System | Status |
| --- | --- |
| Windows 10 / 11 (x64) | Built and tested. Installers: `.exe` (NSIS) and `.msi`. |
| macOS 11+ (Apple Silicon and Intel) | Compiles and builds in CI. Not yet tested by hand. Installer: `.dmg`. |
| Linux (x64, glibc 2.35+, e.g. Ubuntu 22.04+, Fedora 36+) | Compiles and builds in CI. Not yet tested by hand. Packages: `.AppImage`, `.deb`, `.rpm`. |

Platform differences:

- **Windows** lists folders with `FindFirstFileExW` (large-fetch mode), so no file is ever opened. Junctions and symlinks are not followed. OneDrive/Dropbox cloud-only files are reported separately because they use no disk.
- **macOS / Linux** use the standard directory APIs. A scan stays on one filesystem, so `/proc`, `/sys`, network mounts and other disks are skipped unless you scan them directly. Hard-linked files are counted once.
- Windows counts hard links once per link (the system folders use many), which can push a full-drive total slightly above "used". The Overview shows that amount separately.

## Privacy

- **No network access.** The app makes no network requests: no updates, telemetry, fonts or analytics. Its content security policy only allows the app's own files and its local bridge to the scanner.
- **Everything stays on your computer.** Scan history is saved in your user app-data folder. Settings (skipped folders, hidden charts) are saved in the app's local storage. Nothing leaves the machine.
- **Release installers are built by GitHub Actions** on clean GitHub machines from the source in this repository, so they contain nothing from any developer's computer.

## Install

Download the installer for your system from the [Releases](../../releases) page.

## Build from source

You need [Node.js](https://nodejs.org) 20+ and [Rust](https://rustup.rs).

- **Windows:** the MSVC toolchain plus the Visual Studio C++ Build Tools, or the GNU toolchain (see below).
- **macOS:** the Xcode command line tools.
- **Linux:** `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`.

```powershell
npm install
npm run tauri dev      # run the app
npm run tauri build    # build installers into src-tauri/target/release/bundle/
```

### Making a release

Push a version tag. The `Release` workflow builds the installers for all three systems and attaches them to a draft release, which you publish from the Releases page.

```powershell
git tag v0.1.0
```
```powershell
git push origin v0.1.0
```

### Keeping the toolchain inside the project (Windows)

You can keep Rust out of your user profile. Install it into `dependencies/` (gitignored) with the GNU toolchain, which needs no Visual Studio:

```powershell
$env:RUSTUP_HOME = "$PWD\dependencies\rustup"; $env:CARGO_HOME = "$PWD\dependencies\cargo"
.\rustup-init.exe -y --no-modify-path --profile minimal --default-host x86_64-pc-windows-gnu
```

After that, run `. .\scripts\env.ps1` in each new shell before `npm run tauri ...`. `src-tauri/.cargo/config.toml` makes the GNU toolchain use Rust's bundled linker.

### Working on the UI in a browser

The UI runs in a plain browser on canned data from your own scan:

```powershell
cd src-tauri; cargo run --example bench -- C:\ --dump ../public/fixture.json; cd ..
npm run dev            # http://localhost:1420
```

`public/fixture.json` contains your real folder names. It is gitignored.

### Disk usage while building

Rust build output (`src-tauri/target/`) grows fast. The dev profile keeps it smaller: no debug info, and no incremental cache for dependencies. To reclaim the space:

```powershell
cd src-tauri; cargo clean
```

## Project layout

```
src-tauri/src/
  fsys.rs      platform layer (shared types)
  fs_win.rs    Windows: Win32 directory listing and drives
  fs_unix.rs   macOS/Linux: directory listing, mounts, free space
  scan.rs      parallel scanner, builds the folder tree with type and age totals
  query.rs     summary, ranked folders, folder detail
  history.rs   scan snapshots and growth between scans
  lib.rs       Tauri commands, progress events, move to trash
src/
  views/       Overview, Folders, File types, Age, Growth, Home, Scanning
  components/  scan prompt, right-click menu, customize panel, legend
  charts/      hand-rolled SVG and HTML charts
  lib/         API client, formatting, palette, settings, browser mock
```

## Credits

- UI components from [Astryx](https://github.com/meta/astryx) (neutral theme)
- Line figures from [Hairline](https://github.com/lucasmarkes/hairline)
- Icons from [Lucide](https://lucide.dev)
- Motion follows [Emil Kowalski's](https://github.com/emilkowalski/skills) timing and easing rules
- Inspired by [WinDirStat](https://windirstat.net) and [Everything](https://www.voidtools.com)

## License

MIT
