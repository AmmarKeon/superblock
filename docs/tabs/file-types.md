# File types tab

Key <kbd>3</kbd>. What kinds of files fill the scan, by [category](../concepts.md#file-types-categories) and by extension.

![File types](../media/types.png)

Blocks (pencil): **By category**, **Extensions: count against size**, **Top extensions**.

## By category

A bar for each category that has data, longest first. Switch between **Size** (bytes) and **Count** (files); the order follows the measure. The header shows bytes and files across the visible categories and their average file size.

Hover a bar for size, files, average file size, and share of what's shown. The legend below switches categories off everywhere.

**Size vs Count.** *Code & data* is often tiny by size and huge by count; *Video* is the opposite. Switching between them shows which categories are a few big files and which are swarms.

## Extensions: count against size

A scatter with one dot per extension (up to the 80 biggest by bytes), coloured by category.

- **Across**: number of files with that extension (log scale).
- **Up**: total bytes (log scale, with round binary ticks like 1 GB, 10 GB, 100 GB).
- **Diagonal guide lines**: equal average file size, at 1 KB, 1 MB and 1 GB. A dot on the 1 MB line has files averaging 1 MB.

How to read it:

| Where a dot sits | What it means | Typical extensions |
|---|---|---|
| Top-left | Few, huge files | `.vhdx`, `.iso`, `.mp4`, `.pak` |
| Top-right | Lots of files and lots of bytes | `.dll`, `.jpg` |
| Bottom-right | Swarms of tiny files | `.js`, `.json`, `.pyc` |
| Bottom-left | Rare and small; rarely interesting | |

Hover a dot for the extension, file count, size and average size. **Click a dot** to see folders holding that kind of file. Hidden categories drop their dots.

## Top extensions

A table of the 40 biggest extensions by bytes (after hiding categories):

| Column | Meaning |
|---|---|
| Extension | `.mp4`, or *none* for files without an extension |
| Category | With its colour |
| Size | Total bytes |
| Share | Percent of the whole scan |
| Files | Count |
| Average file | Size ÷ files |

Extensions are lower-cased, so `.JPG` and `.jpg` are one row. Anything after the last dot counts as the extension if it is 15 characters or shorter; a name like `.gitignore` (dot first) has no extension.

## Scenarios

- **"My Documents folder is 80 GB, why?"** Scan or browse to it, then look here: a big *Video* or *Archives & disks* bar usually explains it. The table names the exact extension.
- **"How much is cache I could clear?"** Read the *Cache, temp & logs* bar, then go to Folders › Rank by Type › Cache, temp & logs to find where it is.
- **"What is this unknown extension using 40 GB?"** Find it in the table. Its category is *Other* if the app doesn't know it; search folder names in Folders to find where it lives.
