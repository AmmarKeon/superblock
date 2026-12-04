# Age tab

Key <kbd>4</kbd>. How old the data is, by last-modified time, and which folders nobody has touched.

![Age](../media/age.png)

Read [Old files and folders not changed in a year](../concepts.md#old-files-and-folders-not-changed-in-a-year) first; this tab is built on the difference.

At the top, a switch picks the measure for the whole tab: **Last changed** (default) or **Last opened** (see [Last opened](../concepts.md#last-opened)). With *Last opened* the totals, the age bars, the heatmap and both lists use when files were opened, and **Folders not opened in a year** replaces *Folders not changed in a year*. If no scanned drive records opens, the switch says why and the tab stays on *Last changed*. Drives that can't be trusted are left out, and when only some files have a recorded open the tab says *from N% of files*.

Blocks (pencil): **Totals**, **Size by last modified**, **File type × last modified**, **Folders not changed in a year**, **Folders with the most old files**.

## Totals

| Figure | Meaning |
|---|---|
| Not changed in a year | Size of folders where nothing inside changed for a year, and how many such folders |
| Old files | Size of files last changed over a year ago, and percent of the scan |
| Old files 3y+ | The same for over three years |
| Changed this month | Size of files changed in the last 30 days |

## Size by last modified

(With *Last opened* this is *Size by last opened*, and the heatmap is *File type × last opened*. Clicking through to Folders is only offered for last changed, because Folders filters by last change.)

A bar for each of the six [age buckets](../concepts.md#age-and-last-modified), from *This week* to *Over 3 years*, in the age colours. Hover for size and share. **Click a row** to open Folders filtered to files last modified in that range.

## File type × last modified

A heatmap: one row per visible category, one column per age bucket. Each cell is shaded by its bytes, on a square-root scale so small cells stay visible next to big ones. Hover a cell for its exact bytes.

What it shows at a glance:

- Which *kinds* of data go stale. Old *Video* and *Images & 3D* are often footage and photos already backed up elsewhere.
- A bright *Cache, temp & logs* cell in an old column means leftovers nothing has cleaned up.
- *Apps & games* is often bright in old columns even on an active system, because installed files are written once.

Hidden categories drop their rows.

## Folders not opened in a year

With *Last opened*, the list shows the largest folders where nothing inside was opened for a year, outermost only. The *Folders with the most old files* list becomes the folders with the most bytes not opened in a year.

## Folders not changed in a year

The 12 largest folders not changed in a year, outermost only, as bars in the oldest age colour. Hover for their size, folder size, last change inside, and file count. Click a bar to open the folder in Folders; **See all** opens the **Not changed in a year** list. Right-click for the [folder menu](../actions.md). With none, a settled-layers figure says *None*.

These are the safest places to look for space to reclaim or archive: nothing anywhere inside has changed for a year.

## Folders with the most old files

The 12 hotspots holding the most space in files over a year old. Click a bar to open the folder in Folders; **See all** opens the **Old files** list. Their folders may well be active, as the subtitle says. This is where to look for old material buried in busy places, like a `Downloads` folder that gets new files every day but still holds years-old installers.

## Scenarios

- **"Can I delete this 50 GB folder?"** If it's on the list of folders not changed in a year, nothing inside has changed for a year. Check the last change inside in the tooltip, then right-click › Show in Explorer and decide.
- **"Why is Windows in old files but not in the not-changed-in-a-year list?"** Most of `Windows` was written at install and never changed, so those files are old. Some file inside changes every day, so the folder is not dormant. Both are true.
- **"I copied my files to a new drive and everything looks new."** Copying usually keeps last-modified times, but some tools reset them. If everything looks new, the tool you copied with reset them, and this tab can't recover the original dates.
