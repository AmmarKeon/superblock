# The interface

Superblock has one window with a sidebar on the left and the main area on the right. The main area shows one of three screens: **home** before any scan, **scanning** while a scan runs, and the **tabs** once a scan is done.

![Folders view](media/folders.png)

## Sidebar

The sidebar is open by default. Hide it with the panel button at its top right or <kbd>Ctrl</kbd>+<kbd>B</kbd> (<kbd>⌘</kbd>+<kbd>B</kbd> on Mac), and the main area takes the full width. A panel button at the top left of the main area brings it back. The app remembers whether it was open.

From top to bottom:

- **Logo and name.**
- **Drives.** One row per drive, with its name or letter, its label (`Games`, `Backup`), free space, and a meter of how full it is. The meter turns to a warning colour above 90% full. When you have more than one drive, **All drives** comes first, showing the combined used space and the number of drives. Optical drives (CD, DVD) are never listed.
  - The row whose results are on screen is highlighted.
  - A small blue dot marks every target scanned since you opened the app. Clicking one of those shows its results **instantly**, without scanning again. See [Scanning](scanning.md#scanned-targets-stay-open-until-you-close-the-app).
  - Clicking any other row opens the [scan prompt](#scan-prompt). It never starts a scan by itself.
  - Rows are disabled while a scan is running.
- **Scan a folder…** opens your system's folder picker, then the scan prompt for that folder.
- **Shortcut hints** at the bottom. They change with the screen: on the tabs they include <kbd>1</kbd>–<kbd>5</kbd>, <kbd>R</kbd> and <kbd>/</kbd>; while scanning, <kbd>Esc</kbd>.

## Home screen

Shown when the app starts. A line figure sits above a card for each drive: letter or mount point, how full it is in percent, the label or drive kind (*Local disk*, *Removable drive*, *Network drive*, *RAM disk*), a meter, and *used of total*. With several drives, an **All drives** card comes first. Below the cards is **Scan a folder…**.

While the drive list is loading, three placeholder cards show. If listing drives fails, the error appears under the button.

## Scan prompt

Every scan starts with this prompt, so a stray click never starts a long scan.

![Scan prompt](media/scan.png)

It shows:

- A line figure: a magnifier for one drive or folder, connected nodes for **All drives**.
- The target's name.
- For drives: **used** (with percent), **free**, and how long the **last scan** took and when, or *never scanned*.
- For **All drives**: a chip for each included drive with its used space.
- **Skip these folders**: the target's skip list. Each entry has a remove button. **Add folders to skip** opens a multi-select folder picker that starts in the target. With nothing skipped, an empty-drawer figure says *Nothing skipped*.
- **Cancel** and **Scan**. **Scan** has focus, so <kbd>Enter</kbd> starts the scan and <kbd>Esc</kbd> closes the prompt.

Changes to the skip list save as you make them, even if you then cancel. See [Scanning](scanning.md#skipping-folders).

## Scanning screen

A sieve figure, the target name, and the folder being read right now (cut short with an ellipsis if it's long; hover to see it all). Four live counters update ten times a second:

| Counter | Meaning |
|---|---|
| Found | Bytes found so far |
| Files | Files counted |
| Folders | Folders counted |
| Files / second | Average speed since the start |

Below them: **Cancel**, the elapsed time, and how many folders couldn't be read, if any. <kbd>Esc</kbd> also cancels. Cancelling returns you to the previous scan's results if there were any, otherwise to the home screen.

## Header

After a scan, the top of the main area shows:

- The target (`D:\`, `All drives`, or the folder path).
- A meta line: how long ago it was scanned, how long the scan took, file count, folder count, and *N skipped* if the skip list wasn't empty.
- **Rescan**: scans the same target again with its current skip list, without the prompt. <kbd>R</kbd> does the same.

## Tabs

Below the header: the **pencil** button, then the five tabs. Click a tab or press <kbd>1</kbd>–<kbd>5</kbd>. On narrow windows the tab strip scrolls sideways. The app remembers the last tab, and opens on **Folders** the first time.

| Tab | What it answers |
|---|---|
| [Overview](tabs/overview.md) | What's on this drive, in one screen |
| [Folders](tabs/folders.md) | Which folders are biggest, browsing like a file manager |
| [File types](tabs/file-types.md) | What kinds of files take the space |
| [Age](tabs/age.md) | How old the data is, and what nobody has touched |
| [Growth](tabs/growth.md) | What changed since the last scan of this target |

The header also warns when the numbers are stale: results older than 15 minutes get a *Results from …* pill next to **Rescan**, so a target you scanned earlier in the session is never mistaken for a fresh scan.

## Details: Essentials or All

Next to the pencil, a **Details** switch chooses how much each tab shows. **All** is the full depth (the default): every chart, number and control. **Essentials** hides the most technical widgets and locks Folders to Browse-by-size, for a first pass or a less technical viewer. Nothing is removed: switching back to **All** shows everything again, and the pencil's per-widget switches keep working in both modes.

## The pencil: choose what each tab shows

The pencil opens a panel at the top of the current tab listing every chart, number and table on it, grouped as **Charts**, **Numbers**, **Tables** and **Lists**, each with a switch. It shows how many are on (*7 of 12 shown*). Switching one off removes it at once; the panels beside it widen to fill the row.

Choices are saved per tab and survive restarts. Everything is on by default. Close the panel with its × button or the pencil.

## Legends that switch categories off

Where a legend lists the nine [file categories](concepts.md#file-types-categories), each item is a button. Clicking one hides that category everywhere: in the Overview composition bar and its totals, the Folders bars and details, the File types chart, scatter and table, and the Age heatmap. A hidden item shows as an empty outlined swatch. **Show all** appears while any category is hidden.

What changes when you hide a category:

- Charts and totals that are split by type drop it, and "shown" totals and shares are recomputed without it.
- Folder *sizes* and rankings do not change. A folder full of video still ranks by its full size; its bar just has no video segment.
- The choice is saved, and applies across tabs and restarts.

Legends only list categories that have data in the current scan.

## Tooltips

Hover any bar segment, bar, point or heatmap cell to see its exact values: size, file count, share, and so on. Tooltips follow the pointer and never block clicks.

## Right-click

Right-click any folder anywhere (rows, bars, chart labels, the details panel, the growth list) for the [folder menu](actions.md). Right-clicking empty space shows nothing. Text fields keep the normal copy and paste menu.

## Command menu

<kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd>+<kbd>K</kbd>) opens a searchable menu:

- **Go to**: each tab, with its number key (after a scan).
- **Scan**: **Rescan** (same skip list, no prompt), **Scan all drives**, **Scan C: …** for each drive, **Scan a folder…**. A target already scanned this session reads **Open all drives** or **Open C: …** and opens its results instantly, like clicking it in the sidebar.
- **Folders**: type two or more letters to find folders by name across the whole scan, with size and path. Picking one opens the Folders tab inside that folder.
- **App**: **Settings**, and **Theme: System**, **Theme: Light** and **Theme: Dark**. The one in use is marked *current*.

Drive commands follow the sidebar rule: a target scanned this session opens instantly, anything else asks first. **Rescan** (or <kbd>R</kbd>) reuses the current skip list without asking. To change the list, click the *N skipped* note in the header, or right-click any folder and choose **Skip in future scans**.

## Toasts

A short message appears at the bottom for four seconds after an action that has no other visible result, such as *Downloads will be skipped in future scans of C:* or *Old renders moved to the Recycle Bin*.

## Empty, loading and error states

- While data loads, grey placeholder shapes the size of the coming content show instead of spinners.
- Empty lists show a small line figure and a short line, such as *No subfolders*, *No folders match* or *None*.
- If a list fails to load, an unplugged-cable figure shows the error and a **Try again** link.

## Small screens and laptops

The layout adapts to the window's width, not the screen's:

- Wide windows put the Folders details panel beside the list; below about 980 px of main area it moves underneath.
- Paired charts (for example Concentration and Biggest hotspots) sit side by side when there is room and stack when there isn't.
- Number grids fit as many columns as the width allows.
- Folder rows drop the share column below about 860 px, then the rank and bar below about 600 px, keeping name and size.
- On short windows (under 760 px tall) the sidebar's shortcut hints hide and spacing tightens.
- The window can shrink to 760 × 540.

Hiding the sidebar gives the main area about 260 px more.

## Light and dark

The app follows your system's light or dark setting, and switches when the system does, without a restart. To fix one, open **Settings › Theme** and pick **System**, **Light** or **Dark**, or type *theme* in the command menu. The choice is saved on this computer and also sets the window's title bar.

Every chart keeps the same colours in the same places in both themes; only their shade changes, so a category or an age bucket looks like itself either way. The age colours always make the oldest files stand out most: lightest on dark, darkest on light.

## Motion

Animation is limited to what helps you follow a change: lists fade in once when results arrive (refinements then swap instantly), dialogs and menus scale from where they opened. Keyboard actions never animate. If your system is set to reduce motion, the app turns animation off.
