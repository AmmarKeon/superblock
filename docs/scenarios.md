# Scenarios

Walk-throughs for common goals, then what the app does in unusual situations.

## Goals

### "My C: drive is almost full"

1. Click `C:` in the sidebar and press **Scan**.
2. On **Folders** (Browse), the top row is the biggest top-level folder, usually `Users`, `Windows` or `Program Files`. Click into it, and keep clicking the biggest row.
3. Stop when the space is spread over several rows instead of one big one. That's where the space really is.
4. Shortcut: press **Where the space is** to jump straight to those places.
5. Right-click a folder you don't need › **Move to Recycle Bin…**, confirm, then empty the Recycle Bin to get the space back.

Check the Overview too: a large **Not visible to the scan** figure means part of the used space is in files the scan can't read (page file, hibernation file, restore points, other users' folders). See [Troubleshooting](troubleshooting.md#scanned-is-less-than-the-drives-used-space).

### "Which games take the most space?"

Scan the drive that holds them. In Browse, go to `SteamLibrary › steamapps › common` (or your launcher's folder). Each game is a row, biggest first, with its share of the folder. Right-click › **Open** to see it in Explorer; uninstall through the launcher rather than the Recycle Bin, so the launcher knows it's gone.

### "Find stuff I haven't touched in years"

1. **Age** tab: **Folders not changed in a year** lists the biggest folders where nothing changed for a year.
2. For a ranked view with more rows: Folders › **Not changed in a year**.
3. Hover a bar to see when the last change inside happened.
4. Archive to an external drive or delete.

### "Where are all my videos (or photos, archives…)?"

Folders › **By type** › *Video*. Each row's value is the video inside that folder. For a scan-wide view, see the **File types** tab.

### "Clean up developer junk"

Search `node_modules`, `target`, `.gradle`, `__pycache__`, `.venv` or `obj` in Folders with More options › **Show: All folders**. Every match across the scan is listed by size. Old project folders show up on the Age tab's "Folders not changed in a year" list too.

### "What ate 20 GB since last week?"

Rescan the same target. The **Growth** tab shows the net change and, in *What changed*, the folders that grew most. The parent chain is collapsed, so the top rows are the real causes. Common ones: a Windows update leaving `Windows.old` or `SoftwareDistribution`, a game patch, a browser or app cache, a phone backup.

### "Scan everything at once"

Click **All drives**. In Browse you start with each drive as a row. Ranked modes skip that level and rank folders across every drive together, so the biggest folder anywhere is first.

### "Never scan a folder again"

Right-click it › **Skip in future scans**, or add it in the scan prompt's **Skip these folders**. Each target has its own list. Use this for slow network shares, VM disks you don't care about, or folders you can't read anyway.

### "Track one project folder over time"

Use **Scan a folder…** on it every so often. Its [Growth](tabs/growth.md) history is separate from the drive's.

## Edge cases

| Situation | What happens |
|---|---|
| You click a drive by accident | Nothing scans. The prompt opens; press **Cancel** or <kbd>Esc</kbd>. If it was already scanned this session, its results open instead |
| You go back to a drive scanned earlier in the session | Its results open at once, as they were at that scan. Press <kbd>R</kbd> to refresh |
| You close and reopen the app | Every target needs a new scan. Growth still compares with the last scan's snapshot |
| You cancel a scan | Partial data is thrown away. You return to the previous results, or the home screen if there were none. No history is saved |
| A scan is running and you click another drive | Drive buttons are disabled until it finishes or you cancel |
| A folder can't be read (permissions) | It's skipped and counted as *not readable*. Its size goes into *Not visible to the scan* on the Overview |
| A junction or symlink points elsewhere | It's not followed, so nothing is counted twice and loops are impossible |
| A file is deleted or created during the scan | Whatever was listed at the moment each folder was read is counted. Rescan for an exact picture |
| OneDrive files are "online-only" | Counted as cloud-only, left out of folder sizes, never downloaded |
| A removable drive is unplugged after scanning | The results stay. **Open**, **Show in Explorer** and **Move to Recycle Bin** fail with an error until it's back |
| You delete a folder outside the app | The results still show it until you rescan. Moving it to the bin from the app then fails with an error |
| Moving to the Recycle Bin fails (file in use, too big, no bin on a network drive) | The confirmation shows the error and nothing changes in the results |
| You scan an empty folder | Every total is zero; lists show *No subfolders* or *None* |
| A folder has more than 1,000 subfolders | Browse shows the biggest 1,000. Search to find others |
| A folder name is very long | It's cut short with an ellipsis; hover for the full path |
| Path written right to left, or with emoji | Shown as written; paths are isolated so they don't flip the line |
| Only one drive | **All drives** isn't offered |
| A drive is full above 90% | Its meter turns to the warning colour |
| Network drive in All drives | Included. It can be slow; skip its root if you don't want it |
| Optical drive (DVD) | Never listed |
| First scan of a target | Growth says there's no earlier scan; rescan later to compare |
| Two different targets share folders (`C:` and All drives) | Separate skip lists, separate histories |
| You hide every category in a legend | Type-split charts are empty and **Show all** brings them back. Folder sizes and rankings don't change |
| Window made very small | Layout stacks; the list keeps name and size. Minimum window size is 760 × 540 |
| localStorage unavailable | Settings fall back to defaults and aren't saved; everything else works |
