# Age tab

Key <kbd>4</kbd>. How old the data is, by last-modified time, and which folders nobody has touched.

![Age](../media/age.png)

Read [Old files and dormant folders](../concepts.md#old-files-and-dormant-folders) first; this tab is built on the difference.

Blocks (pencil): **Totals**, **Bytes by last modified**, **File type × last modified**, **Dormant folders**, **Folders with the most old files**.

## Totals

| Figure | Meaning |
|---|---|
| Dormant folders | Bytes in folders where nothing inside changed for a year, and how many such folders |
| Old files 1y+ | Bytes in files unchanged for over a year, and percent of the scan |
| Old files 3y+ | The same for over three years |
| Changed this month | Bytes in files written in the last 30 days |

## Bytes by last modified

A bar for each of the six [age buckets](../concepts.md#age-and-last-modified), from *This week* to *Over 3 years*, in the age colours. Hover for bytes and share.

## File type × last modified

A heatmap: one row per visible category, one column per age bucket. Each cell is shaded by its bytes, on a square-root scale so small cells stay visible next to big ones. Hover a cell for its exact bytes.

What it shows at a glance:

- Which *kinds* of data go stale. Old *Video* and *Images & 3D* are often footage and photos already backed up elsewhere.
- A bright *Cache, temp & logs* cell in an old column means leftovers nothing has cleaned up.
- *Apps & games* is often bright in old columns even on an active system, because installed files are written once.

Hidden categories drop their rows.

## Dormant folders

The 12 largest dormant folders, outermost only, as bars in the oldest age colour. Hover for dormant size, folder size, the newest change inside, and file count. Right-click for the [folder menu](../actions.md). With none, a settled-layers figure says *None*.

These are the safest places to look for space to reclaim or archive: nothing anywhere inside has been written for a year.

## Folders with the most old files

The 12 hotspots holding the most bytes in files over a year old. Their folders may well be active, as the subtitle says. This is where to look for old material buried in busy places, like a `Downloads` folder that gets new files every day but still holds years-old installers.

## Scenarios

- **"Can I delete this 50 GB folder?"** If it's on the dormant list, nothing inside has changed for a year. Check the newest change in the tooltip, then right-click › Show in Explorer and decide.
- **"Why is Windows in old files but not dormant?"** Most of `Windows` was written at install and never changed, so those files are old. Some file inside changes every day, so the folder is not dormant. Both are true.
- **"I copied my files to a new drive and everything looks new."** Copying usually keeps last-modified times, but some tools reset them. If everything looks new, the tool you copied with reset them, and this tab can't recover the original dates.
