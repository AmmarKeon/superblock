# Overview tab

Key <kbd>1</kbd>. The whole scan on one screen: what kind of data, how much, how old, and how concentrated.

![Overview](../media/overview.png)

Every block below can be switched off with the [pencil](../interface.md#the-pencil-choose-what-each-tab-shows). The pencil lists them as Charts (Composition, Last modified by month, Concentration, Size by folder depth), Lists (Biggest hotspots) and Numbers (each figure in the number grid).

## Composition

One wide bar splitting the scanned space into the nine [file categories](../concepts.md#file-types-categories), always in the same order (Video first, Other last) so colours never move between scans, followed by two grey segments when the target is a whole drive or all drives:

- **Not visible to the scan** (darker grey): used space the scan couldn't account for.
- **Free** (lighter grey): free space on the drive or drives.

The header shows **shown** bytes (all visible categories), what percent of the scan that is, and the file count.

Hover a segment for its size, file count and share of what's shown. **Click a segment** to open the Folders tab filtered to that type. Click a legend item to hide that category everywhere; the shown totals recalculate. See [Legends](../interface.md#legends-that-switch-categories-off).

**Scenario.** You hide *Apps & games* and *Cache, temp & logs* on a game drive. The bar now shows only your own media and documents, and the header says how much space that is and what share of the drive it takes.

## Number grid

| Figure | Value | Small line |
|---|---|---|
| Scanned | Total size scanned | Percent of the drive's capacity (drives only) |
| Files | File count | Average file size |
| Folders | Folder count | Files per folder |
| Old files | Bytes in files last changed over a year ago | Percent of scanned, *not changed in a year* |
| Not changed in a year | Bytes in folders where nothing inside changed for a year | How many folders |
| Hotspots | Number of [hotspots](../concepts.md#hotspots) | *where the space really sits* |
| File extensions | Number of distinct extensions | |
| Empty folders | Readable folders with no files and no subfolders | |
| Cloud-only files | Bytes in cloud placeholders | How many placeholders |
| Not visible to the scan | Drive *used* minus *scanned* | How many folders weren't readable |
| Counted more than once | *Scanned* minus drive *used* | *hard-linked files* |
| Skipped folders | Entries on the skip list used for this scan | |

The last three appear only when they apply: *Not visible* and *Counted more than once* need a whole-drive scan, and only one of them can be above zero at a time. Hover *Old files*, *Not changed in a year* or *Counted more than once* for a one-line explanation. Definitions: [Concepts](../concepts.md).

## Last modified by month

A bar per month, counting back from the current month, showing how many bytes were last changed in that month, so you can see when your data was created or last changed. Switch the span between **2y**, **5y**, **10y** and **20y** (default 10y). Files older than the span are left off the chart. Hover a month for its size. **Click a month** to see the folders holding files from that period: the month's age range (this month, last 6 months, last year, 1–3 years, over 3 years) becomes a filter chip on Folders.

Typical shapes:

- A tall bar in a single month: a big install, copy or backup happened then.
- A steady slope: data that accumulates, like photos.
- Little in the last year and lots before: a drive mostly holding old data.

## Concentration

A curve of how bytes are spread across folders, using each folder's own files. The x-axis is the share of folders, biggest first, on a log scale from 0.01% to 100% so the first fractions of a percent get room; the y-axis is the share of bytes they hold. Guide lines mark where the curve reaches 50% and 80%. Hover anywhere for *Top N% of folders hold N% of the space*. **See the biggest folders** under the heading opens Folders.

The header gives three readings, for 50%, 80% and 99%. For example, **0.2% → 50%** means 0.2% of folders hold half of all bytes. A curve that shoots up early means a few folders hold almost everything, which is good news: cleaning a handful of places frees most of the space.

## Biggest hotspots

The eight largest [hotspots](../concepts.md#hotspots), as bars. Hover for the full path, size, files and share of the scan. Right-click for the [folder menu](../actions.md). Click a bar to open that folder in Folders. **See all** opens Folders with the **Where the space is** button.

When Concentration is switched off this list takes the full width, and the other way round.

## Size by folder depth

A bar for each depth level (up to 16), showing the size of files sitting directly in folders at that depth. Click a level to see its folders in Folders (*Depth N* chip). The header names the depth with the most bytes and how many levels deep the scan goes. Hover for size and folder count.

Shallow peaks mean big files near the top (videos in `D:\Movies`); deep peaks mean data buried in nested structures (`node_modules`, game asset trees, app caches).
