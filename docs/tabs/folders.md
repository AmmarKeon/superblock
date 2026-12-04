# Folders tab

Key <kbd>2</kbd>. The main tab: every folder, biggest first. It opens in **Browse** mode at the top level of what you scanned, and works like a file manager that sorts by size.

![Folders](../media/folders.png)

The layout is a list on the left and a **details panel** on the right (or below, on narrow windows).

## Controls

| Control | Options | Default |
|---|---|---|
| **Show** | Browse, Hotspots, All folders, Direct files | Browse (remembered) |
| **Rank by** | Size, Dormant, Old files, Not opened, Unopened folders, Files, Type | Size |
| **Type** (only with Rank by Type) | One of the nine categories | Video |
| **Depth** (not in Browse) | Any, 1, ≤2, ≤4 | Any |
| **Colour** | Type, Age | Type |
| **Search** | Folder name | empty |

### Show

- **Browse**: the folders directly inside the current folder, plus a row for the loose files there. Click to go deeper. This is the default.
- **Hotspots**: every [hotspot](../concepts.md#hotspots) in the scan, ranked. Best for "where is the space really?"
- **All folders**: every folder in the scan, ranked. Parents and children both appear, so the top is usually a chain like `Users`, `you`, `AppData`.
- **Direct files**: every folder ranked by the files directly inside it, ignoring subfolders. Finds folders that hold huge files themselves, like `Downloads` or a video export folder.

The three ranked modes show up to 300 folders. Browse shows up to 1,000 subfolders.

### Rank by

The value each row is ranked and measured by. The bar length, the number on the right and the share all use it.

| Rank by | Row value |
|---|---|
| Size | Folder size (in Direct files: size of its own files) |
| Not opened | Bytes in files not opened for over a year inside it (drives that don't record opens are left out) |
| Unopened folders | Size, if nothing inside was opened for a year and its parent isn't [unopened](../concepts.md#last-opened); otherwise left out |
| Dormant | Size, if the folder is [dormant](../concepts.md#old-files-and-dormant-folders) and its parent isn't; otherwise left out |
| Old files | Bytes in files unchanged for over a year inside it |
| Files | Number of files inside it |
| Type | Bytes of the chosen category inside it |

Folders with a value of zero are left out, so *Rank by Dormant* lists only dormant folders. *Not opened* and *Unopened folders* appear only when at least one scanned drive records opens; otherwise a line explains why they're hidden.

### Depth

Limits ranked modes to folders at most that many levels below the target. *1* gives only the top-level folders; *Any* has no limit.

### Colour

Each bar is split into segments:

- **Type**: by file category, in the category colours. Hidden categories leave a gap.
- **Age**: by age bucket, dark blue (this week) to pale blue (over 3 years). A bar that is mostly pale is old data.

The legend under the list matches the choice. In Type mode its items switch categories on and off.

### Search

Filters by folder name, ignoring case, as you type (with a short delay). The match is anywhere in the name: `steam` finds `Steam`, `SteamLibrary` and `steamapps`.

- In **Browse**, search looks through everything *below the current folder*, at any depth, and the placeholder says *Search in this folder* once you're inside one. Clear the field to return to the normal one-level view.
- In ranked modes, search looks through the whole scan.

Press <kbd>/</kbd> from anywhere to jump to the Folders tab with the search field focused.

## The list

The line above the list shows how many folders matched and a total: in Browse, the current folder's size; in ranked modes, the sum of the ranked value (for example *1.2 TB in old files*). In Browse inside a subfolder it also reminds you that <kbd>Backspace</kbd> goes up.

Each row shows:

| Column | Meaning |
|---|---|
| Rank | Position in the list |
| Name | Folder name |
| Second line | In Browse: *N folders · N files* inside it. In ranked modes or when searching: the full path |
| Bar | Length relative to the first row; segments by type or age |
| Value | The ranked value |
| Share | Percent of the current folder (Browse) or of the whole scan (ranked modes). With Rank by Files, share of files |

The first time results arrive, rows fade in one after another. Changing a control afterwards swaps them instantly.

### Files in this folder

In Browse, ranked by Size and not searching, the files sitting directly in the current folder get their own grey row, **Files in this folder**, with their count and total. It's sorted in with the subfolders by size, so subfolders plus that row always add up to the folder's total. All bars, this one included, share one scale.

### Going in and out (Browse)

- **Click** a folder with subfolders to go inside it. Clicking one with no subfolders selects it instead, showing it in the details panel.
- The **path bar** above the list shows where you are, as `D: › SteamLibrary › steamapps`. Click any part to jump there.
- <kbd>Backspace</kbd> or <kbd>Alt</kbd>+<kbd>←</kbd> goes up one level.
- In ranked modes, **double-click** a row to switch to Browse inside it.

Going into a folder clears the search and the selection.

### Keyboard in the list

Focus the list, then <kbd>↑</kbd> <kbd>↓</kbd> move the selection, <kbd>Home</kbd> and <kbd>End</kbd> jump to the ends, and <kbd>Enter</kbd> or <kbd>Space</kbd> opens the row, as a click does.

## Details panel

Shows the selected folder. In Browse with nothing selected, it shows the folder you're in. In ranked modes the first row is selected automatically.

Its parts (each can be switched off with the pencil):

- **Path** as clickable crumbs, and the folder name.
- **Numbers**: size and share of the scan, files, subfolders, bytes directly inside, bytes in old files, and the newest change inside (*3 months ago*). If the folder is dormant, the last label says so.
- **File types in this folder**: a bar by category, with the top four categories and their shares.
- **Last opened**: when anything inside was last opened (*2 years ago*), labelled *not opened in a year* when it was over a year ago, and *from N% of files* when the drive records only some opens. Hidden when the drive can't say. Hover for why.
- **Last modified in this folder**: a bar by age bucket, labelling buckets that hold 5% or more.
- **Subfolders**: up to 200 subfolders with sizes and small bars. Click one to go there (Browse) or select it (ranked modes).
- **Show in Explorer** (Finder on Mac): opens the folder's parent with it selected.
- **Open here**: switches to Browse inside this folder. Hidden if you are already there or it has no subfolders.

Switching off **Folder details panel** with the pencil gives the list the full width.

## All drives scans

After an **All drives** scan, the top level in Browse is the drives themselves (`C:`, `D:`, …), so you start by picking a drive. Ranked modes skip the drive level and begin with the folders on each drive, because "C: is the biggest" isn't useful. Depth counts from the drive: *Depth 1* means top-level folders on each drive.

## Typical uses

| Question | Settings |
|---|---|
| What's taking space on this drive? | Browse, Size. Click into the biggest row until it stops being one big child |
| Where are the big piles, without clicking? | Hotspots, Size |
| What can I archive? | All folders, Dormant |
| Which folders are full of stale files, even if active? | Hotspots, Old files, Colour by Age |
| Where are all my videos? | Hotspots, Type › Video |
| Which folders have the most tiny files? | All folders, Files |
| Where is `node_modules` hiding? | Any mode, search `node_modules` |
| What's in my Downloads root, not subfolders? | Direct files, Size |
