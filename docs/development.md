# Development

Superblock is a [Tauri 2](https://tauri.app) app: a Rust backend that scans and answers queries, and a React 19 + TypeScript front end that draws everything. The glossary of terms is in [CONTEXT.md](../CONTEXT.md).

## Layout

```
src-tauri/                 the Cargo workspace root and the desktop app
  crates/superblock-core/  the engine, shared by the app and the CLI (no Tauri)
    src/fsys.rs        shared types (RawEntry, EntryKind, Drive) and the per-OS switch
    src/fs_win.rs      Windows: FindFirstFileExW listing, drive list, disk space
    src/fs_unix.rs     macOS/Linux: std::fs listing, mounts, statvfs, hard-link keys
    src/scan.rs        parallel walk, the folder tree, categories, age buckets
    src/query.rs       Summary, ranked folder lists, folder detail
    src/history.rs     snapshots on disk and growth between scans
    src/dupes.rs       duplicate finding: size groups, 64 KB check, BLAKE3, duplicate folders, keep-one plans. The only code that reads file contents
    examples/bench.rs  headless scan for timing, and fixture dumps
  crates/superblock-cli/   the `superblock` command (depends on superblock-core only; see docs/cli.md)
    src/lib.rs         arguments (clap), every command, exit codes, --from / --save wiring
    src/out.rs         every JSON output as a struct (also the JSON Schema), plain-text tables
    src/saved.rs       the saved-scan file: header + zstd(postcard(Scan))
    src/main.rs        Ctrl+C handling and the process entry point
  src/lib.rs          Tauri commands, the session cache, progress events, move to trash
  tauri.conf.json     window, bundle, installer and security settings
  capabilities/       what the front end may call (opener, dialog)
src/
  App.tsx          shell: sidebar, phases, keyboard, right-click, dialogs
  Palette.tsx      Ctrl+K command menu
  views/           Home, Scanning, Overview, Folders, Types, Age, Growth
  components/      ScanDialog, FolderMenu (+ TrashDialog), Customize, ToggleLegend, Art
  charts/          SegBar, HBars, svg.tsx (Timeline, Pareto, ExtScatter, Heatmap, HistoryLine), tip.tsx
  lib/             api.ts, format.ts, palette.ts, prefs.ts, theme.ts, ui.tsx, icons.tsx, mock.ts, demo.ts
  styles.css       tokens, components, container queries
scripts/           icons, README art, screenshots, release file names, toolchain env
docs/              these pages, and docs/media for README images
```

## How a scan flows

1. **Prompt.** `ScanDialog` collects the target's roots and skip list (from localStorage) and calls `api.scan(roots, exclude)`.
2. **Command.** `start_scan` in `lib.rs` spawns a thread running `scan::run`. A second thread emits a `scan-progress` event every 100 ms from atomic counters.
3. **Walk.** `scan::run` lists the root, then recurses into subfolders in parallel with rayon. Each folder becomes a `Node` with its own files' size, count, per-category bytes (`cat[9]`), per-age bytes (`age[6]`) and newest write time. Skipped paths are a set of normalised keys checked before descending. Global tallies (extensions, months, type × age, cloud) are merged under mutexes per folder, not per file.
4. **Finish.** Nodes are rolled up so each folder's totals include its subtree, children are sorted by size, and the tree is flattened into preorder with a `span` per node, so "everything under X" is a contiguous slice. With several roots, a synthetic *All drives* node 0 sits above the drives.
5. **Store.** The `Scan` goes into `AppState.scans`, a map from scan target to result kept for the whole session, and becomes the current one. Every query reads the current target; `open_scan` switches it without scanning. Nothing is written to disk except the snapshot. `history::record` writes the snapshot and computes `Growth`. A `scan-done` event carries the `Summary`.
6. **Query.** Tabs call `top_folders`, `folder_detail`, `get_summary` and `get_growth`. Queries run against the in-memory tree; nothing touches disk.
7. **Remove.** `trash_folder(id)` calls the `trash` crate, then `Scan::remove(id)` marks the subtree removed and subtracts its numbers from every ancestor, and returns a fresh `Summary`.

## Commands

| Command | Arguments | Returns |
|---|---|---|
| `list_drives` | | `Drive[]` |
| `start_scan` | `key`, `roots`, `exclude` | starts; events `scan-progress`, `scan-done`, `scan-cancelled`. The result is kept under `key` (the scan target) for the session |
| `open_scan` | `key` | `Summary` of a target scanned this session and makes it current, or null |
| `cached_scans` | | targets scanned this session, with time, duration and total |
| `cancel_scan` | | |
| `get_summary` | | `Summary` |
| `top_folders` | `Query { mode, sort, cat, min_depth, max_depth, within, search, limit }` | `{ rows, matched, matched_key_sum }` |
| `folder_detail` | `id` | `{ folder, crumbs, children (≤200) }` |
| `get_growth` | | `Growth` or null |
| `trash_folder` | `id` | `Summary` |

`mode` is `total`, `hotspot` or `own`; `sort` is `size`, `cold`, `dormant`, `cat` or `files`. With `within`, only that folder's subtree is ranked and depth counts from it.

## The command line

`superblock-cli` is a second front end over `superblock-core`: no Tauri, no WebView (about 2 MB stripped). Build and try it from `src-tauri`:

```
cargo run -p superblock-cli -- report C:
cargo test -p superblock-cli
```

`-p superblock-cli` builds only the engine and the CLI. Its program is called `superblock`, like the desktop app's, so release builds of both share a name: use a separate `CARGO_TARGET_DIR` (the release workflow does) if you build both and care about which file you run. Output shapes live in `src/out.rs`; the doc comment on each field is the documentation and the source of `superblock schema`. The tests scan a small temporary folder, check every command's JSON against the schema, that a saved scan answers like the target, and the exit codes. Growth history goes through `history::record` (`scan` only) and `history::compare` (read-only). See [the command line](cli.md).

## Front-end conventions

- **No hard-coded prose about data.** Every number and sentence that describes the scan is computed from it.
- **Numbers** go through `lib/format.ts`: binary units, at most one decimal, never exponents.
- **Colours** are CSS custom properties, never hex values in components. See [Colour tokens](#colour-tokens).
- **Any element that is a folder** spreads `folderAttrs(folder, size)` so the global right-click handler finds it.
- **Widgets** are declared per tab as `*_WIDGETS` (`simple: true` marks what Simple shows) and checked with `useShown(tab)(id)`, so the pencil can list and hide them. `UiProvider` takes the tab list; `view-level` (`simple`, `full`, `custom`) is the saved view, migrated from the old `detail-level`.
- **Explanations** go through `components/Help.tsx`: `PanelHead` (heading plus `?`, written out in Simple), `PanelNote` and `HelpTip`. Charts that lead to Folders pass `pick` (bars, segments) or `onPick` and the App turns it into a `FolderIntent` for the Folders tab.
- **Settings** go through `usePref` / `readPref` / `writePref` with the `superblock:` prefix, wrapped so the app works without storage.
- **Figures** from Hairline go through `components/Art.tsx`.
- **Motion** follows the rules in the design notes: no animation on keyboard actions, only first-render staggers, `prefers-reduced-motion` respected.

## Colour tokens

Every colour is a custom property in `src/styles.css`, with one value per theme:

- `:root` holds the dark set. `@media (prefers-color-scheme: light)` switches to the light set when the page has no `data-theme`, and `:root[data-theme="light"]` applies it when chosen. The guard `:root:where(:not([data-theme="dark"]))` lets an explicit choice beat the system both ways. The light set appears twice, identically: keep the two blocks in step.
- `lib/theme.ts` holds the choice (`superblock:theme`: `system`, `light` or `dark`). `main.tsx` hands it to Astryx's `<Theme mode>`, which sets `data-theme` on `<html>` (or removes it for System), so Astryx's own components (dialogs, the command menu, segmented controls) follow too. In Tauri it also calls `getCurrentWindow().setTheme()` so the title bar matches. `?theme=light` or `?theme=dark` in the URL forces a theme for one page load without saving it.
- `lib/palette.ts` maps each category to `var(--cat-1)` … `var(--cat-9)` and each age bucket to `var(--age-1)` … `var(--age-6)`, plus `GREW`, `SHRANK`, `SEQ` and the `NEUTRAL` marks. Charts use these strings as-is, so a theme switch repaints without re-rendering. Category order is fixed forever, because it's the colour-blind-safety mechanism; never reorder or cycle it.

| Group | Tokens |
|---|---|
| Surfaces and ink | `--bg`, `--surface`, `--raised`, `--line`, `--ink`, `--ink-2`, `--ink-3`, `--grid`, `--accent`, `--scrollbar` |
| Categories, fixed slots | `--cat-1` Video … `--cat-9` Other |
| Age, one hue | `--age-1` This week … `--age-6` Over 3 years: lightest-is-oldest on dark, darkest-is-oldest on light |
| Growth and chart neutrals | `--seq`, `--grew`, `--shrank`, `--centre-line`, `--axis-line`, `--guide-line`, `--space-hidden`, `--space-free`, `--files-here`, `--dot-other`, `--heat-empty`, `--heat-full`, `--heat-ink-full` |
| Chrome | `--meter-track`, `--warn`, `--danger`, `--danger-soft`, `--tip-bg`, `--menu-bg`, `--menu-sep`, `--menu-hover`, `--row-selected`, `--skel-hi`, `--shadow-tip`, `--shadow-menu`, `--figure-*` (Hairline strokes) |

When you change a category or age colour, run the dataviz palette validator against each theme's own surface (`#1a1a19` dark, `#fcfcfb` light): categorical slots 1–8 without `--ordinal` (slot 9, Other, is a deliberate grey), the age ramp with `--ordinal`.

## Building

Requirements: Node.js 20+, Rust, and the platform's webview build tools (see the [README](../README.md#build-from-source)).

```powershell
npm install
npm run tauri dev
npm run tauri build
```

### Toolchain inside the project (Windows)

The maintainer keeps Rust inside `dependencies/` (gitignored) with the GNU toolchain, so nothing lands in the user profile and no Visual Studio is needed:

```powershell
$env:RUSTUP_HOME = "$PWD\dependencies\rustup"; $env:CARGO_HOME = "$PWD\dependencies\cargo"
.\rustup-init.exe -y --no-modify-path --profile minimal --default-host x86_64-pc-windows-gnu
. .\scripts\env.ps1
```

`src-tauri/.cargo/config.toml` sets `link-self-contained=yes` for the GNU target, which avoids clashes with other MinGW installs on the PATH.

### Keeping build output small

The dev profile builds without debug info and optimises dependencies once (`opt-level = 2`, no incremental) so `target/` stays around 1.5 GB instead of many times that. `cd src-tauri; cargo clean` reclaims it all.

## The browser demo

`npm run dev` serves the UI at `http://localhost:1420`. Outside Tauri, `lib/api.ts` swaps in `lib/mock.ts`, which serves a made-up five-drive dataset from `lib/demo.ts` (system, games, media, work, backup), so every screen works in a normal browser.

| URL parameter | Effect |
|---|---|
| `?fixture` | Use `public/fixture.json`, a dump of a real scan, instead of the demo data |
| `?shot=overview` (or `folders`, `types`, `age`, `growth`) | Scan the demo data and open that tab |
| `?shot=dialog` | Open the All drives scan prompt |
| `&mode=hotspot` | Set the Folders **Show** mode |
| `&open=D:\SteamLibrary\steamapps\common` | Start browsing inside that demo folder |
| `&rail=closed` | Start with the sidebar hidden |
| `&theme=light` (or `dark`) | Force a theme for this page load, without saving it |

Make a fixture from your own disk (it stays gitignored and is never bundled into builds):

```powershell
cd src-tauri; cargo run --release -p superblock-core --example bench -- C:\ --dump ../public/fixture.json
```

Without `--dump`, the example just times a scan.

## Assets

| Script | Produces |
|---|---|
| `node scripts/icons.mjs` | `src-tauri/icons/*` from `src/assets/logo-small.svg` (≤48 px) and `logo.svg` (larger), including a multi-size `icon.ico`. Uses headless Edge (`BROWSER` overrides the path) |
| `node scripts/readme-art.mjs` | `docs/media/logo.svg` and the three download buttons |
| `bash scripts/screenshots.sh` | `docs/media/*.png` from the demo data with headless Edge, 1440 px wide at 2× scale, in the dark theme (the README's). `THEME=light` writes light ones to `docs/media/light/` instead; `PORT` points it at another dev server |
| `src-tauri/linux/io.github.AmmarKeon.superblock.metainfo.xml` | AppStream metadata shipped in the AppImage, `.deb` and `.rpm`. Add a `<release>` entry for each version |

## Continuous integration

- **check.yml**, on every push to `main` and every pull request: type-check and build the front end, and `cargo check` on Windows, macOS and Ubuntu.
- **release.yml**, on a `v*` tag: builds installers on Windows, macOS (Apple Silicon and Intel) and Ubuntu 22.04 with `tauri-action` into a draft release. A `name-files` job then runs `scripts/release-names.sh`, which renames every file by operating system (`Superblock-Windows-Setup.exe`, `Superblock-macOS-Apple-Silicon.dmg`, …) and writes the *Which file do I need?* table into the release notes, then `scripts/appimage-update.sh`, which repacks the AppImage with update information (`gh-releases-zsync`) and uploads the matching `.zsync`. Run the workflow by hand with a tag to redo just those two steps on an existing release.
- **check.yml** also validates the AppStream file (`src-tauri/linux/*.metainfo.xml`) with `appstreamcli`.

## Releasing

1. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, and add a `<release>` to the AppStream file.
2. Commit, then `git tag v1.0.1` and `git push --tags`.
3. Wait for the Release workflow. Check the draft on the Releases page, then publish it.

The README's Windows button links to `releases/latest/download/Superblock-Windows-Setup.exe`, so it always serves the newest published release.
