<div align="center">

<img src="docs/media/logo.svg" width="112" alt="Superblock icon: three stacked disk platters, one sector lit blue">

# Superblock

**Every folder on every drive, ranked biggest to smallest.**

Scan one drive or all of them at once, then browse them like a file manager.<br>
Every folder shows its size, what kind of files fill it, how old they are, and how much it grew since last time.

<a href="../../releases/latest/download/Superblock-Windows-Setup.exe"><img src="docs/media/download-windows.svg" width="300" alt="Download Superblock for Windows"></a>
<a href="../../releases/latest"><img src="docs/media/download-macos.svg" width="300" alt="Download Superblock for macOS"></a>
<a href="../../releases/latest"><img src="docs/media/download-linux.svg" width="300" alt="Download Superblock for Linux"></a>

<sub>Version 1.1.0 · Windows 10 and 11, macOS 11+, Linux · free and open source · never touches the internet<br>Not sure which file? The <a href="../../releases/latest">release page</a> has a table for every system · <a href="../../releases">all versions</a></sub>

<br>

<img src="docs/media/folders.png" width="100%" alt="Superblock's Folders view browsing D: › SteamLibrary › steamapps › common. Eight games are ranked by size, from Call of Duty at 231.4 GB down to Hades II at 9.8 GB, each with a bar coloured by file type. The panel on the right shows the folder's totals, file types, age and subfolders.">

<sub>All screenshots use made-up demo data.</sub>

</div>

<br>

## What it shows

### Browse, biggest first

Folders opens at the top of your drive, one level deep, the way a file manager does. Click a folder to go inside it; click the path or press <kbd>Backspace</kbd> to go back up. Loose files sitting directly in a folder get a row of their own, sorted in with the subfolders, so the sizes always add up. One click on **Biggest**, **Where the space is**, **Not changed in a year**, **Old files**, **Most files** or **By type** answers the common questions, and every chart leads to the matching folders.

Superblock is built for technical people first, but it asks on first launch whether to **Keep it simple** (the main charts, each with a plain explanation) or **Show me everything**. You can switch any time; nothing is removed.

### Everything at a glance

<img src="docs/media/overview.png" width="100%" alt="The Overview: a bar splitting all five drives by file type, then free space; a grid of totals; a chart of size by the month files were last changed; and a curve showing how few folders hold most of the bytes">

- **Composition**: every drive split into video, apps and games, images, archives, audio, documents, code, cache and other, next to space the scan can't see and free space. Click a legend item to switch that type off; every total recalculates without it.
- **Last modified by month**: when your files were last changed, over 2, 5, 10 or 20 years.
- **Concentration**: how few folders hold most of the space. On a typical drive, a fraction of a percent of folders holds half of everything.
- **Biggest hotspots** and **size by folder depth**.

Use the pencil next to the tabs to choose which charts, numbers and tables each tab shows.

### Find what's eating the space

<img src="docs/media/hotspots.png" width="100%" alt="The Hotspots ranking across all drives: camera footage, laptop backups and game folders ranked by size">

**Where the space is** (hotspots) ranks the folders where the space actually lives: the ones where no single subfolder holds half. That skips the obvious `C:\` → `C:\Users` → `C:\Users\you` chain and goes straight to `Camera`, `Backups` and `steamapps`. You can also rank every folder, only the files directly inside, or by **not changed in a year**, **old files**, **not opened in a year**, **file count** or one **file type**.

### What kind of files

<img src="docs/media/types.png" width="100%" alt="File types: categories by size, a scatter of every extension by file count against total size with lines of equal average file size, and a table of the top extensions">

Every extension on one chart: file count against total size, both on log scales, with guide lines for 1 KB, 1 MB and 1 GB average files. Huge single files sit top-left (`.vhdx`, `.mp4`); swarms of tiny ones sit bottom-right (`.js`, `.json`).

### How old it is

<img src="docs/media/age.png" width="100%" alt="Age: totals for folders not changed in a year and old files, size by last modified, a heatmap of file type against age, and the biggest folders not changed in a year">

- **Not changed in a year**: folders where nothing anywhere inside changed for a year. These are safe bets for cleaning up or archiving.
- **Old files**: files unchanged for a year, even inside folders that are busy every day. `Windows` has plenty of those, but it was changed this year.
- A heatmap of **file type × age** shows which kinds of data go stale.

### What changed since last time

<img src="docs/media/growth.png" width="100%" alt="Growth: totals since the previous scan, the scanned size across eight scans, and a diverging bar chart of which folders grew and which shrank">

Every scan is saved on your computer. Scan the same place again and you see the net change, what was added and freed, and exactly which folders grew or shrank. A parent folder is hidden when one child explains most of its change, so the list points at the real cause.

## How to use it

### 1. Install it

Every file on the [release page](../../releases/latest) is named after its system: `Superblock-Windows-Setup.exe`, `Superblock-macOS-Apple-Silicon.dmg`, `Superblock-Linux.AppImage` and so on.

Superblock updates itself: it checks GitHub for a new version at startup and installs it when you say so.

**Windows**: download `Superblock-Windows-Setup.exe` and run it. It's a normal installer:

- Choose **just for you** (no admin, installs to your user folder) or **for all users** (installs to `Program Files`).
- Pick the folder with **Browse**, and the Start menu folder.
- It adds a **Start menu** shortcut and a **desktop** shortcut, and registers in **Settings › Apps** with an uninstaller.

If Windows says *"Windows protected your PC"*, click **More info**, then **Run anyway**. That appears because the installer isn't code-signed yet. Prefer MSI? There's a `.msi` too.

**macOS**: download `Superblock-macOS-Apple-Silicon.dmg` (M1 and newer) or `Superblock-macOS-Intel.dmg`, open it and drag Superblock to Applications. The app isn't signed by Apple yet, so the first time, right-click it and choose **Open**.

**Linux**: use `Superblock-Linux.AppImage` (make it executable and run it), or install the `.deb` (Ubuntu, Debian) or `.rpm` (Fedora, Red Hat). Superblock is also listed in the [AppImage catalog](https://appimage.github.io/Superblock/), and the AppImage updates in place with [AppImageUpdate](https://github.com/AppImageCommunity/AppImageUpdate) or Gear Lever.

### 2. Pick what to scan

<img src="docs/media/scan.png" width="100%" alt="The scan prompt for All drives: used and free space, the size of each drive, and a list of folders to skip">

Click a drive, **All drives**, or **Scan a folder…**. Superblock asks first, shows the space used and free and how long the last scan took, and lets you choose folders to skip. Skipped folders are remembered per drive.

### 3. Right-click any folder

Anywhere a folder appears, in lists, charts, the details panel or the growth list, right-click it:

| Action | What it does |
|---|---|
| **Open** | Opens the folder in your file manager |
| **Show in Explorer / Finder** | Opens the parent with the folder selected |
| **Copy path** / **Copy name** | Copies it to the clipboard |
| **Look inside this folder** | Browses into it |
| **Skip in future scans** | Adds it to the skip list for that drive |
| **Move to Recycle Bin / Trash** | Asks first, never deletes permanently, and updates every chart without a rescan |

<details>
<summary><b>Keyboard shortcuts</b></summary>

<br>

| Keys | What it does |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>K</kbd> (<kbd>⌘</kbd> + <kbd>K</kbd> on Mac) | Command menu: jump to a tab, scan a drive, or find any folder by name |
| <kbd>Ctrl</kbd> + <kbd>B</kbd> | Hide or show the sidebar |
| <kbd>1</kbd> – <kbd>6</kbd> | Switch tabs |
| <kbd>/</kbd> | Search folders |
| <kbd>Backspace</kbd> | Go up one folder |
| <kbd>↑</kbd> <kbd>↓</kbd>, <kbd>Enter</kbd> | Move through the list, open a folder |
| <kbd>R</kbd> | Scan again |
| <kbd>?</kbd> | Show these shortcuts in the app |
| <kbd>Esc</kbd> | Cancel a running scan |

</details>

## Good to know

- **It never touches the internet.** No updates, telemetry, fonts or analytics. The app's content security policy only allows its own files and its local bridge to the scanner.
- **It reads file contents only when you ask.** A scan never opens a file. The Duplicates tab's **Find duplicates** is the one exception: after a prompt that says what it reads, it opens files that might be duplicates, read-only, only to compare them. Nothing leaves your computer.
- **Everything stays on your computer.** Scan history lives in your user app-data folder; settings live in the app's local storage.
- **Fast.** On Windows it lists folders across many threads, and a scan never opens a file. A 250 GB system drive with 1.3 million files takes about 25 seconds without admin rights.
- **Shortcuts aren't followed.** Junctions and symlinks are skipped, so nothing is counted twice. On macOS and Linux a scan stays on one filesystem (no `/proc`, `/sys` or network mounts) and hard-linked files are counted once.
- **Cloud-only files** from OneDrive or Dropbox are counted separately, because they use no disk.
- **Windows hard links**: system folders hard-link many files, and Windows reports each link, so a full-drive total can come out slightly above "used". The Overview shows that amount on its own.

## For scripts and AI agents

`superblock` is the same scanner without a window. It prints JSON when piped, so a script or an AI agent can ask "what is using my space?" with one call instead of running `du` and `find` over and over:

```
superblock report C:                      # one compact overview, about 1,000 tokens
superblock scan C: --save c.sbscan        # scan once...
superblock top --from c.sbscan --rank dormant   # ...then ask as often as you like
```

It is read-only, never touches the network, and shares Growth history with the app. See the [command-line guide](docs/cli.md), which includes a snippet to paste into your project's `AGENTS.md`.

## Documentation

The [docs](docs/README.md) cover every tab, control and number in detail: [concepts](docs/concepts.md) such as hotspots and folders not changed in a year, [scenarios](docs/scenarios.md) from "my drive is full" to edge cases, [the command line](docs/cli.md), [privacy](docs/privacy.md), [platforms](docs/platforms.md), [troubleshooting](docs/troubleshooting.md) and [development](docs/development.md). Want to help? See [CONTRIBUTING.md](CONTRIBUTING.md).

## Supported systems

| System | Status |
| --- | --- |
| Windows 10 / 11 (x64) | Tested. `.exe` (NSIS) and `.msi` installers |
| macOS 11+ (Apple Silicon and Intel) | Builds in CI, not yet tested by hand. `.dmg` |
| Linux (x64, Ubuntu 22.04+, Fedora 36+, Arch and similar) | AppImage tested by hand; `.deb` and `.rpm` not yet. See [platforms](docs/platforms.md) |

## Build from source

You need [Node.js](https://nodejs.org) 20+ and [Rust](https://rustup.rs).

- **Windows**: the MSVC toolchain plus the Visual Studio C++ Build Tools, or the GNU toolchain (below).
- **macOS**: the Xcode command line tools.
- **Linux**: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`.

```powershell
npm install
npm run tauri dev      # run the app
npm run tauri build    # installers land in src-tauri/target/release/bundle/
```

<details>
<summary><b>More for contributors</b></summary>

<br>

**Releases.** Push a tag like `v1.0.1`. The `Release` workflow builds the installers for all three systems on GitHub's machines and attaches them to a draft release; publish it from the Releases page.

**Toolchain inside the project (Windows).** To keep Rust out of your user profile, install it into `dependencies/` (gitignored) with the GNU toolchain, which needs no Visual Studio:

```powershell
$env:RUSTUP_HOME = "$PWD\dependencies\rustup"; $env:CARGO_HOME = "$PWD\dependencies\cargo"
.\rustup-init.exe -y --no-modify-path --profile minimal --default-host x86_64-pc-windows-gnu
```

Then run `. .\scripts\env.ps1` in each new shell before `npm run tauri …`.

**UI in a plain browser.** `npm run dev` opens the UI at `http://localhost:1420` on made-up demo data. Add `?fixture` to use a dump of your own scan (from `src-tauri`: `cargo run -p superblock-core --example bench -- C:\ --dump ../public/fixture.json`, gitignored). `bash scripts/screenshots.sh` regenerates the README screenshots from the demo data with headless Edge.

**Disk space.** Rust build output grows fast; `cd src-tauri; cargo clean` reclaims it.

**Layout.**

```
src-tauri/crates/superblock-core/   the engine: platform layer, parallel scanner,
                                    rankings, summary, growth between scans
src-tauri/src/lib.rs                Tauri commands, session cache, move to trash
src/settings/                       the Settings window, one file per section
src/             views/  components/  charts/  lib/
```

</details>

## Credits

UI components from [Astryx](https://github.com/meta/astryx) · line figures from [Hairline](https://github.com/lucasmarkes/hairline) · icons from [Lucide](https://lucide.dev) · motion after [Emil Kowalski's](https://github.com/emilkowalski/skills) rules · inspired by [WinDirStat](https://windirstat.net) and [Everything](https://www.voidtools.com)

## License

MIT
