# Right-click menu and Recycle Bin

## Where it works

Right-click any folder, anywhere it appears:

- Rows in the Folders list, including the **Files in this folder** row (which acts on the current folder)
- The details panel and its subfolder list
- Bars in Biggest hotspots, Folders not changed in a year and Folders with the most old files
- Rows in Growth's What changed

Copies in the [Duplicates](tabs/duplicates.md) tab have their own menu: **Open file**, **Show in Explorer**, **Copy path**. The folder path beside each copy opens the normal folder menu.

Right-clicking anything that isn't a folder does nothing, and the browser's own menu never appears. Text fields keep their normal copy and paste menu.

## The menu

The top shows the folder name and its size (or, in Growth, its change). Then:

| Action | What it does | Shown when |
|---|---|---|
| **Open** | Opens the folder in Explorer, Finder or your file manager | Always in the app |
| **Show in Explorer** / **Finder** / **file manager** | Opens the parent folder with this one selected | Always in the app |
| **Copy path** | Copies the full path | Always |
| **Copy name** | Copies the folder name only | Always |
| **Look inside this folder** | Goes to the Folders tab and browses inside it | The folder is in the current scan |
| **Skip in future scans** | Adds the folder to the current target's [skip list](scanning.md#skipping-folders), with a confirming toast. Current results don't change | Always |
| **Move to Recycle Bin…** (**Trash…** on macOS and Linux) | Asks first, see below | The folder is in the current scan |

Growth rows are paths from saved snapshots, not folders in the current scan, so they get the first five actions only.

Keyboard: <kbd>↑</kbd> <kbd>↓</kbd> move between items, <kbd>Enter</kbd> runs one, <kbd>Esc</kbd> closes. Clicking elsewhere, switching windows or resizing also closes it. The menu stays on screen near the window edges.

## Move to Recycle Bin

Choosing **Move to Recycle Bin…** opens a confirmation with a basket figure, the folder name, its size and full path, and **Cancel** / **Move to Recycle Bin**. Nothing happens until you confirm. Cancel is the safe default; <kbd>Esc</kbd> cancels.

When you confirm:

1. The folder is moved to the Recycle Bin (Windows) or Trash (macOS, Linux) through the system's own mechanism. **It is never deleted permanently.** You can restore it from there as usual.
2. The folder and everything inside it are removed from the scan results, and every parent's size, file count, types and ages drop by the same amount.
3. Every tab refreshes at once: totals, charts, rankings and the Overview. No rescan is needed. The file-type and age breakdowns (the Types tab, the timeline and the heatmap) update too: just before moving the folder, Superblock reads it once more (sizes and dates only, never contents) to know what to take off them. That read happens in the background, so the window stays responsive while a large folder moves.
4. A toast confirms: *Old renders moved to the Recycle Bin*.

If it fails, for example because a file inside is open in another program or you lack permission, the dialog stays open and shows the system's error. Nothing is removed from the results. Close the other program and try again, or cancel.

Things to know:

- **Free space doesn't change until you empty the Recycle Bin.** Moving to the bin only moves the files. The scan results show the folder gone; the drive's free space in the sidebar won't rise until you empty the bin.
- **Very large folders on Windows** may be too big for the Recycle Bin, which has a size limit per drive. Superblock asks Windows to recycle without showing any dialog, so Windows refuses rather than deleting permanently, and the error appears in the confirmation. Delete it yourself in Explorer if that's what you want, or raise the Recycle Bin's size limit in its properties.
- **A folder that changed since the scan.** If the folder's size on disk differs from the scanned size by more than 5%, the file-type and age breakdowns are left as they were, because taking off the new contents would skew unrelated folders. They catch up on the next scan. Sizes, counts and rankings update either way.
- **Hard links** (macOS, Linux): a file with another link outside the trashed folder can be taken off the file-type and age breakdowns twice. Rare; the next scan corrects it.
- **Growth** keeps comparing the two scans as they were. Rescan to see the deletion there.
- **Network drives** often have no Recycle Bin. Moving fails with an error rather than deleting permanently.

## Skip in future scans

Adds the folder to the skip list of the target you're viewing (`C:`, `All drives`, or the scanned folder). It takes effect on the next scan or rescan. Undo it by removing the entry in the [scan prompt](interface.md#scan-prompt).
