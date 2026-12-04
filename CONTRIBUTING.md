# Contributing

Thanks for helping. Bug reports, platform testing and pull requests are all welcome.

## Before you start

- Read [CONTEXT.md](CONTEXT.md). It fixes one name for each idea (*dormant folder*, *old file*, *hotspot*, *scan target*), and code, docs and UI text use those names.
- [docs/development.md](docs/development.md) explains the layout, how a scan flows through the code, the browser demo and the release process.
- For anything bigger than a fix, open an issue first so we can agree on the shape.

## Run it

```powershell
npm install
npm run tauri dev
```

`npm run dev` alone opens the UI in a browser on made-up demo data, which is the fastest way to work on the interface.

## Before you open a pull request

```powershell
npx tsc --noEmit
npm run build
cd src-tauri; cargo test --all-targets
```

- **Test on the platform you changed.** Say in the pull request which systems you ran it on, and how. CI builds all three, but it can't click through the app.
- **Add a test for a bug fix** when the logic can be tested without a GUI.
- **Keep pull requests to one change.** A fix, a feature or a cleanup, not all three.
- **No new network access.** Superblock never connects to the internet, except the updater, and the content security policy enforces it. Pull requests that add telemetry, more update checks, remote fonts or similar won't be merged.
- **Never delete permanently.** Anything that removes files goes through the system's Recycle Bin or Trash, after the user confirms.

## Style

- Numbers go through `src/lib/format.ts`: binary units, at most one decimal, no exponents.
- Colours come from `src/lib/palette.ts`. Never reorder the category slots; the order is what keeps them distinguishable for colour-blind users. Check new colours with the dataviz `validate_palette` script.
- Text the app shows about your data is computed from the data, never hard-coded.
- Any element that represents a folder spreads `folderAttrs(...)`, so the right-click menu works on it.
- Rust: match the surrounding style. `cargo fmt` isn't enforced yet.

## First-time contributors

GitHub holds CI on pull requests from new contributors until a maintainer approves the run. If your checks show as waiting, that's why.
