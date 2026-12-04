# Superblock documentation

Superblock scans a drive, several drives or one folder, and ranks every folder in it by size. This folder explains everything the app does, what each number means, and what to expect in common and unusual situations.

New here? Read [Getting started](getting-started.md), then [Concepts](concepts.md). The few terms in Concepts, such as *hotspot* and *old files*, are explained in one line wherever they appear in the app.

## Using the app

| Page | What it covers |
|---|---|
| [Getting started](getting-started.md) | Install, run the first scan, update, uninstall |
| [Concepts](concepts.md) | What the app measures: size, hotspots, folders not changed in a year, old files, file types, age, hidden and double-counted bytes |
| [The interface](interface.md) | The window: sidebar, home screen, scan prompt, scanning screen, header, tabs, the pencil, legends, tooltips, toasts, layout on small screens |
| [Scanning](scanning.md) | Choosing what to scan, skipping folders, what the scanner reads and skips, cancelling, rescanning |
| [Right-click menu and Recycle Bin](actions.md) | Every action on a folder, and exactly what moving to the Recycle Bin or Trash does |
| [Keyboard](keyboard.md) | Every shortcut, and where each one works |
| [The command line](cli.md) | `superblock`: every command, JSON output, saved scans, exit codes, and a guide for AI agents |

## The tabs

| Tab | Key | Page |
|---|---|---|
| Overview | <kbd>1</kbd> | [tabs/overview.md](tabs/overview.md) |
| Folders | <kbd>2</kbd> | [tabs/folders.md](tabs/folders.md) |
| File types | <kbd>3</kbd> | [tabs/file-types.md](tabs/file-types.md) |
| Age | <kbd>4</kbd> | [tabs/age.md](tabs/age.md) |
| Growth | <kbd>5</kbd> | [tabs/growth.md](tabs/growth.md) |
| Duplicates | <kbd>6</kbd> | [tabs/duplicates.md](tabs/duplicates.md) |

## Situations and answers

| Page | What it covers |
|---|---|
| [Scenarios](scenarios.md) | Step-by-step walk-throughs ("my drive is full", "what grew this week") and what the app does in edge cases |
| [Privacy and local data](privacy.md) | What is stored, where, and the fact that nothing leaves your computer |
| [Platforms](platforms.md) | How Windows, macOS and Linux differ |
| [Troubleshooting](troubleshooting.md) | Numbers that look wrong, warnings when installing, things that don't open |

## Working on the code

| Page | What it covers |
|---|---|
| [Development](development.md) | Architecture, how a scan flows through the code, building, the browser demo, screenshots, releases |
| [CONTEXT.md](../CONTEXT.md) | The project's glossary: one name and one meaning for each term |
