# Folders tab

Key <kbd>2</kbd>. The main tab: every folder, biggest first. It opens in **Browse** mode at the top level of what you scanned, and works like a file manager that sorts by size.

![Folders](../media/folders.png)

The layout is a list on the left and a **details panel** on the right (or below, on narrow windows).

## What to look for

Above the list, a row of buttons answers the common questions in one click. Each one sets the list for you:

| Button | What you get |
|---|---|
| **Biggest** | Your folders one level at a time, biggest first, like a file manager (Browse by size). The default. |
| **Where the space is** | [Hotspots](../concepts.md#hotspots): folders where the space really sits, not just the parent of one big subfolder |
| **Not changed in a year** | Folders where nothing inside changed for over a year, each listed once. Good candidates to archive |
| **Old files** | Folders holding the most files last changed over a year ago, even when newer files sit beside them |
| **Most files** | Folders with the most files, one level at a time |
| **By type ▾** | A menu of the nine categories: folders holding the most of one kind of file, such as video |

The button that matches the current list is highlighted. In **Simple**, a sentence under the buttons explains the one you picked. The buttons only set the controls below, so anything they can do, the controls can do too.

### Filter chips

When you arrive from a chart, or pick a type or age, a chip under the controls says what the list is filtered by: *Video*, *last modified over 3 years ago*, *Depth 2*, or a folder that grew on the Growth tab. Click its **×** to remove it. Removing the last chip goes back to the plain list.

## More options

Under **More options** are the raw controls. They are open by default in **Full** and **Custom**, and closed in **Simple**.

| Control | Options | Default |
|---|---|---|
| **Show** | Browse, Hotspots, All folders, Directly inside | Browse (remembered) |
| **Rank by** | Size, Not changed, Old files, Not opened, Not opened folders, Files, Type | Size |
| **Type** (only with Rank by Type) | One of the nine categories | Video |
| **Depth** (not in Browse) | Any, 1, ≤2, ≤4 | Any |
| **Colour by** | Type, Age | Type |
| **Search** | Folder name | empty (always visible) |

### Show

- **Browse**: the folders directly inside the current folder, plus a row for the loose files there. Click to go deeper. This is the default.
- **Hotspots**: every [hotspot](../concepts.md#hotspots) in the scan, ranked. Best for "where is the space really?"
- **All folders**: every folder in the scan, ranked. Parents and children both appear, so the top is usually a chain like `Users`, `you`, `AppData`.
- **Directly inside**: every folder ranked by the files directly inside it, ignoring subfolders. Finds folders that hold huge files themselves, like `Downloads` or a video export folder.

The three ranked modes show up to 300 folders. Browse shows up to 1,000 subfolders.

### Rank by

The value each row is ranked and measured by. The bar length, the number on the right and the share all use it.

| Rank by | Row value |
|---|---|
| Size | Folder size (in Direct files: size of its own files) |
| Not changed | Size, if the folder was [not changed in a year](../concepts.md#old-files-and-folders-not-changed-in-a-year) and its parent wasn't; otherwise left out |
| Not opened | Bytes in files not opened for over a year inside it (drives that don't record opens are left out) |
| Not opened folders | Size, if nothing inside was opened for a year and its parent wasn't; otherwise left out. See [Last opened](../concepts.md#last-opened) |
| Old files | Bytes in files unchanged for over a year inside it |
| Files | Number of files inside it |
| Type | Bytes of the chosen category inside it |

Folders with a value of zero are left out, so *Rank by Not changed* lists only folders not changed in a year. *Not opened* and *Not opened folders* appear only when at least one scanned drive records opens; otherwise a line explains why they're hidden.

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
- In ranked modes, **double-click** a row to switch to Browse inside it. Charts on other tabs, the command menu and the folder menu's **Look inside this folder** open Folders inside the folder too.

Going into a folder clears the search and the selection.

### Keyboard in the list

Focus the list, then <kbd>↑</kbd> <kbd>↓</kbd> move the selection, <kbd>Home</kbd> and <kbd>End</kbd> jump to the ends, and <kbd>Enter</kbd> or <kbd>Space</kbd> opens the row, as a click does.

## Details panel

Shows the selected folder. In Browse with nothing selected, it shows the folder you're in. In ranked modes the first row is selected automatically.

Its parts (each can be switched off with the pencil):

- **Path** as clickable crumbs, and the folder name.
- **Numbers**: size and share of the scan, files, subfolders, bytes directly inside, bytes in old files, the last change inside (*3 months ago*) and, where the drive records it, when something inside was last opened. If nothing inside changed for a year, the last label says *not changed in a year*. The label is *last change inside*.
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
| What's taking space on this drive? | **Biggest**. Click into the biggest row until it stops being one big child |
| Where are the big piles, without clicking? | **Where the space is** |
| What can I archive? | **Not changed in a year** (or All folders, Rank by Not changed) |
| Which folders are full of old files, even if active? | **Old files**, Colour by Age |
| Where are all my videos? | **By type** › Video |
| Which folders have the most tiny files? | **Most files** |
| Where is `node_modules` hiding? | Any mode, search `node_modules` |
| What's in my Downloads root, not subfolders? | More options › Show: Directly inside |
