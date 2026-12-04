# Growth tab

Key <kbd>5</kbd>. What changed between the last two scans of the same target.

![Growth](../media/growth.png)

Blocks (pencil): **Totals**, **Size across scans**, **What changed**.

## Before the second scan

Growth needs two scans of the same target. After the first, the tab shows a bar-chart figure, *No earlier scan of this location* with an explanation and a **Rescan now** button. Rescan later (<kbd>R</kbd>) and it fills in.

"Same target" means the same drive, the same **All drives**, or the exact same folder path. A `C:` scan doesn't compare with an **All drives** scan.

## Totals

| Figure | Meaning |
|---|---|
| Compared with | Date of the previous scan, and how long ago |
| Net change | Total now minus total then, signed (`+12.4 GB`, `−3.1 GB`) |
| Added | Sum of growth across the folders that grew, as listed in *What changed* |
| Freed | Sum of shrinkage across the folders that shrank, as listed in *What changed* |
| New folders | Folders of 1 MB or more that weren't in the previous scan |
| Gone folders | Folders of 1 MB or more that are no longer there |

*Added* and *Freed* can both be large while the net change is small: you deleted one thing and something else grew.

## Size across scans

A line of the scanned total at every scan of this target, with dates along the bottom. Hover a point for its date and size. Shown when there are at least two scans.

## What changed

A diverging bar chart of the folders that changed by 1 MB or more, biggest change first. The 40 biggest changes are drawn:

- Bars to the **right**, warm red: the folder **grew**.
- Bars to the **left**, blue: the folder **shrank**.
- The value on the right is the signed change.

Hover a row for before, after and change. Right-click for the [folder menu](../actions.md). With no change over 1 MB, it says so.

### Why some parents aren't listed

When one subfolder explains 80% or more of its parent's change, the parent is hidden and only the subfolder is shown. If `C:\Users\you\Videos\Exports` grew 20 GB, you see `Exports`, not also `Videos`, `you`, `Users` and `C:` each growing about 20 GB. The list points at the real cause.

## How history is stored

Each completed scan saves a snapshot: the path and size of every folder of 1 MB or more (at most 200,000 folders, the biggest). The newest 30 snapshots per target are kept; older ones are deleted, but a small index of every scan's date, total, files and folders is kept forever, so the Size across scans line keeps its full history. Each scan is compared with the one just before it. Cancelled scans save nothing.

Snapshots live on your computer only; see [Privacy](../privacy.md#what-is-stored-and-where). Deleting that folder clears all history.

Moving a folder to the Recycle Bin inside the app updates the other tabs at once, but Growth keeps comparing the two scans as they were. Rescan to include the change.

## Scenarios

- **"My drive lost 30 GB since last week."** Scan it, check *Net change*, then read the top of *What changed*. A game update, a new `Windows.old`, or a growing cache folder usually sits at the top.
- **"I cleaned up; did it work?"** Rescan right after. *Freed* shows the total and the left-hand bars show where.
- **"Track a project folder."** Scan that folder with **Scan a folder…** now and again. It has its own history, separate from the drive's.
