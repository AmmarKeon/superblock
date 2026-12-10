import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Plug, Query as QueryArt } from "@lucasmarkes/hairline/react";
import { openPath } from "@tauri-apps/plugin-opener";
import { api, inTauri, type Detail, type FolderRow, type Mode, type Query, type Sort, type Summary } from "../lib/api";
import { ago, bytes, int, pct, plural } from "../lib/format";
import { AGES, CATS } from "../lib/palette";
import { isWindows, useShown, useUi, type WidgetDef } from "../lib/ui";
import { anyOpened, noOpenedReason, openedNote } from "../lib/opened";
import { usePref } from "../lib/prefs";
import { ChevronDownIcon, ChevronRightIcon, FileIcon, FolderIcon, XIcon } from "../lib/icons";
import {
  fileAgeBucket,
  flattenTree,
  folderIdFromKey,
  folderKey,
  INLINE_FILE_PAGE,
  INLINE_FILE_STEP,
  type FileLoad,
  type FolderLoad,
  type TreeItem,
} from "../lib/folderTree";
import { SegBar } from "../charts/SegBar";
import { CatLegend } from "../components/ToggleLegend";
import { fileAttrs, folderAttrs } from "../components/FolderMenu";
import { ageSegs, catSegs, FolderDetail } from "../components/FolderDetail";
import { Art } from "../components/Art";

export const FOLDERS_WIDGETS: WidgetDef[] = [
  { id: "detail", label: "Folder details panel", group: "Lists", simple: true },
  { id: "legend", label: "Colour legend", group: "Charts", simple: true },
  { id: "d-figures", label: "Details: numbers", group: "Numbers", simple: true },
  { id: "d-type", label: "Details: file types", group: "Charts" },
  { id: "d-age", label: "Details: last modified", group: "Charts" },
  { id: "d-children", label: "Details: subfolders", group: "Lists", simple: true },
  { id: "d-files", label: "Details: largest files", group: "Lists", simple: true },
];

type ColorBy = "type" | "age";
/** "browse" walks the tree inline like an explorer; the others rank the whole scan. */
export type ShowMode = "browse" | Mode;

/**
 * What the folder list can be ranked by. Data-driven: a new measure is one entry
 * here (plus its `Sort` value in lib/api.ts and the engine) and it shows in Rank by.
 * `count` formats the value as a number instead of bytes.
 */
export const RANK_OPTIONS: { value: Sort; label: string; title: string; unit: string; count?: boolean }[] = [
  { value: "size", label: "Size", title: "Total size of everything inside", unit: "" },
  { value: "dormant", label: "Not changed", title: "Size of folders not changed in a year, each listed once", unit: "not changed in a year" },
  { value: "cold", label: "Old files", title: "Bytes in files last changed over a year ago", unit: "in old files" },
  { value: "notopened", label: "Not opened", title: "Bytes in files not opened in a year (needs a drive that records opens)", unit: "in files not opened in a year" },
  { value: "unopened", label: "Not opened folders", title: "Size of folders where nothing inside was opened in a year, each listed once", unit: "in folders not opened in a year" },
  { value: "files", label: "Files", title: "Number of files inside", unit: "files", count: true },
  { value: "cat", label: "Type", title: "Bytes of one file type", unit: "" },
];

export const SHOW_OPTIONS: { value: ShowMode; label: string; title: string }[] = [
  { value: "browse", label: "Browse", title: "Expandable folder and file tree" },
  { value: "hotspot", label: "Hotspots", title: "Folders where the space really sits" },
  { value: "total", label: "All folders", title: "Every folder in the scan, ranked" },
  { value: "own", label: "Directly inside", title: "Ranked by the files sitting directly in each folder, not in its subfolders" },
];

/** The named questions above the folder list. Each one sets Show and Rank by. */
export const QUESTIONS: { id: string; label: string; mode: ShowMode; sort: Sort; help: string }[] = [
  { id: "biggest", label: "Biggest", mode: "browse", sort: "size", help: "Your folders and files as an expandable tree, biggest first. Click a folder to expand it; double-click to focus inside." },
  {
    id: "hotspots",
    label: "Where the space is",
    mode: "hotspot",
    sort: "size",
    help: "Hotspots: folders where the space really sits, not just the parent of one big subfolder. The quickest way to find room.",
  },
  {
    id: "unchanged",
    label: "Not changed in a year",
    mode: "total",
    sort: "dormant",
    help: "Folders where nothing inside changed for over a year. Each is listed once, without its subfolders. Good candidates to archive.",
  },
  { id: "old", label: "Old files", mode: "hotspot", sort: "cold", help: "Folders holding the most files last changed over a year ago, even when newer files sit beside them. Check before deleting." },
  { id: "files", label: "Most files", mode: "browse", sort: "files", help: "Folders with the most files as an expandable tree. Thousands of small files slow down copies and backups." },
];
const TYPE_HELP = "Folders holding the most of one kind of file, such as video or apps.";

/** How each age range reads in a sentence: "last modified over 3 years ago". */
const AGE_WORDS = ["this week", "this month", "in the last 6 months", "in the last year", "1–3 years ago", "over 3 years ago"];

/** A request from another tab or the command menu for what Folders should show. */
export type FolderIntent =
  | { kind: "open"; id: number }
  | { kind: "question"; id: string; select?: number }
  | { kind: "filter"; cat?: number; age?: number }
  | { kind: "growth"; path: string; delta: number }
  | { kind: "depth"; depth: number };

/** Rows fetched when an age filter re-ranks the list here: the engine ranks by size or type, not by one age range. */
const AGE_FETCH = 5000;

const samePath = (a: string, b: string) => {
  const norm = (p: string) => (isWindows ? p.toLowerCase() : p).replace(/(.)[\\/]+$/, "$1");
  return norm(a) === norm(b);
};

function applyAgeRank(rows: FolderRow[], sort: Sort, cat: number, age: number): { rows: FolderRow[]; matched: number; sum: number } {
  const keyOf = (f: FolderRow) => (sort === "cat" ? (f.size ? (f.cat[cat] * f.age[age]) / f.size : 0) : f.age[age]);
  const all = rows.map((f) => ({ ...f, key: keyOf(f) })).filter((f) => f.key > 0);
  all.sort((a, b) => b.key - a.key);
  return { rows: all, matched: all.length, sum: all.reduce((a, f) => a + f.key, 0) };
}

export function Folders({
  summary,
  scanId,
  intent,
  onIntentDone,
  searchNonce,
}: {
  summary: Summary;
  scanId: number;
  intent: (FolderIntent & { nonce: number }) | null;
  onIntentDone: () => void;
  searchNonce: number;
}) {
  const shown = useShown("folders");
  const { hiddenCats, showAllCats, level } = useUi();
  const [modeRaw, setMode] = usePref<ShowMode>("folders-mode", "browse");
  const mode: ShowMode = SHOW_OPTIONS.some((o) => o.value === modeRaw) ? modeRaw : "browse";
  const browse = mode === "browse";
  // The focused folder in browse mode; 0 is the scan root.
  const [cwd, setCwd] = useState(0);
  const [cwdDetail, setCwdDetail] = useState<Detail | null>(null);
  const [sortRaw, setSort] = usePref<Sort>("folders-sort", "size");
  const sort: Sort = RANK_OPTIONS.some((o) => o.value === sortRaw) ? sortRaw : "size";
  const [catRaw, setCat] = usePref("folders-cat", 0);
  const cat = Number.isInteger(catRaw) && catRaw >= 0 && catRaw < CATS.length ? catRaw : 0;
  // An age range picked on a chart: the list is re-ranked here by bytes in that range.
  const [age, setAge] = useState<number | null>(null);
  // A folder opened from the Growth tab, shown as a chip until you move on.
  const [fromGrowth, setFromGrowth] = useState<{ name: string; delta: number; missing: boolean } | null>(null);
  // Last opened (issue #6): its two rankings only exist when some drive records opens.
  const openedOk = anyOpened(summary);
  const effSort: Sort = !openedOk && (sort === "notopened" || sort === "unopened") ? "size" : sort;
  const [depth, setDepth] = useState("any");
  // One level of the folder tree picked on the Overview chart: shows the files directly at that depth.
  const [atDepth, setAtDepth] = useState<number | null>(null);
  const [colorBy, setColorBy] = useState<ColorBy>("type");
  // The raw controls: open by default in Full and Custom, closed in Simple.
  const [moreOpen, setMoreOpen] = useState(level !== "simple");
  useEffect(() => setMoreOpen(level !== "simple"), [level]);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [result, setResult] = useState<{ rows: FolderRow[]; matched: number; sum: number; partial: boolean } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  // Inline tree state: expanded row keys (`f:<id>`, `g:<id>`), loaded children and direct files.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [childrenCache, setChildrenCache] = useState<Map<number, FolderLoad>>(() => new Map());
  const [filesCache, setFilesCache] = useState<Map<number, FileLoad>>(() => new Map());
  const childrenRef = useRef(childrenCache);
  childrenRef.current = childrenCache;
  const filesRef = useRef(filesCache);
  filesRef.current = filesCache;
  const epochRef = useRef(0);

  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollTo = useRef<number | null>(null);
  // Only the first render of a result set staggers in; refinements swap instantly.
  const [stagger, setStagger] = useState(true);

  const isBrowseRoot = browse && !debounced;

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 150);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (searchNonce) searchRef.current?.focus();
  }, [searchNonce]);

  /** Focus / zoom into a folder (browse mode). */
  const enter = (id: number) => {
    setMode("browse");
    setCwd(id);
    setSelected(null);
    setSelectedKey(null);
    setExpanded(new Set());
    setSearch("");
    setDebounced("");
    setFromGrowth(null);
    setAtDepth(null);
  };

  /** Apply a named question: sets Show and Rank by and clears filters. */
  const ask = (q: { mode: ShowMode; sort: Sort }, select?: number) => {
    setMode(q.mode);
    setSort(q.sort);
    setAge(null);
    setFromGrowth(null);
    setDepth("any");
    setAtDepth(null);
    setExpanded(new Set());
    if (q.mode !== "browse") setCwd(0);
    setSelected(select ?? null);
    setSelectedKey(select != null ? folderKey(select) : null);
    scrollTo.current = select ?? null;
  };

  const clearFilter = () => {
    if (sort === "cat") setSort("size");
    setAge(null);
    setAtDepth(null);
    setColorBy("type");
  };

  // Requests from other tabs and the command menu, applied once.
  useEffect(() => {
    if (!intent) return;
    onIntentDone();
    if (intent.kind === "open") {
      setSort("size");
      setAge(null);
      enter(intent.id);
    } else if (intent.kind === "question") {
      const q = QUESTIONS.find((x) => x.id === intent.id);
      if (q) ask(q, intent.select);
    } else if (intent.kind === "filter") {
      ask({ mode: "hotspot", sort: intent.cat != null ? "cat" : "size" });
      if (intent.cat != null) setCat(intent.cat);
      setAge(intent.age ?? null);
      setColorBy(intent.age != null && intent.cat == null ? "age" : "type");
    } else if (intent.kind === "depth") {
      ask({ mode: "own", sort: "size" });
      setAtDepth(intent.depth);
    } else if (intent.kind === "growth") {
      const name = intent.path.split(/[\\/]/).filter(Boolean).pop() ?? intent.path;
      setSort("size");
      setAge(null);
      api
        .top({ mode: "total", sort: "size", search: name, limit: 5000 })
        .then((r) => {
          const hit = r.rows.find((f) => samePath(f.path, intent.path));
          enter(hit ? hit.id : 0);
          setFromGrowth({ name, delta: intent.delta, missing: !hit });
        })
        .catch(() => setFromGrowth({ name, delta: intent.delta, missing: true }));
    }
  }, [intent]);

  // A new scan resets the tree and file caches (not on first show: a chart may have just sent you inside a folder).
  const firstScan = useRef(scanId);
  useEffect(() => {
    setFilesCache(new Map());
    setChildrenCache(new Map());
    if (firstScan.current === scanId) return;
    setCwd(0);
    setSelected(null);
    setSelectedKey(null);
    setExpanded(new Set());
  }, [scanId]);

  // Re-keying sort/cat/age invalidates cached subfolder rankings; bump epoch so stale fetches drop.
  useEffect(() => {
    epochRef.current += 1;
    setChildrenCache(new Map());
  }, [scanId, effSort, cat, age]);

  // Changing mode or search starts with a fresh collapsed list.
  useEffect(() => {
    setExpanded(new Set());
  }, [mode, debounced]);

  // Browser demo only: ?open=<path> starts inside that folder.
  useEffect(() => {
    if (inTauri) return;
    const path = new URLSearchParams(location.search).get("open");
    if (path) import("../lib/demo").then(({ demoIdFor }) => enter(demoIdFor(path)));
  }, [scanId]);

  useEffect(() => {
    if (!browse) return;
    let live = true;
    api
      .detail(cwd)
      .then((d) => live && setCwdDetail(d))
      .catch(() => live && setCwdDetail(null));
    return () => {
      live = false;
    };
  }, [browse, cwd, scanId]);

  const loadChildren = useCallback(
    (id: number, force = false) => {
      const existing = childrenRef.current.get(id);
      if (!force && existing && (existing.loading || existing.rows)) return;
      const myEpoch = epochRef.current;
      setChildrenCache((prev) => {
        const next = new Map(prev);
        next.set(id, { ...prev.get(id), loading: true, error: undefined });
        return next;
      });
      // Inside a dormant/unopened folder every descendant is already dormant/unopened,
      // so rank its children by size instead of filtering them all out.
      const childSort: Sort = effSort === "dormant" || effSort === "unopened" ? "size" : effSort;
      api
        .top({
          mode: "total",
          sort: childSort,
          cat: childSort === "cat" ? cat : undefined,
          within: id,
          min_depth: 1,
          max_depth: 1,
          limit: age != null ? AGE_FETCH : 300,
        })
        .then((r) => {
          if (epochRef.current !== myEpoch) return;
          const rows = age != null ? applyAgeRank(r.rows, sort, cat, age).rows.slice(0, 300) : r.rows;
          setChildrenCache((prev) => {
            const next = new Map(prev);
            next.set(id, { rows, loading: false });
            return next;
          });
        })
        .catch((e) => {
          if (epochRef.current !== myEpoch) return;
          setChildrenCache((prev) => {
            const next = new Map(prev);
            next.set(id, { loading: false, error: String(e) });
            return next;
          });
        });
    },
    [effSort, sort, cat, age],
  );

  const loadFiles = useCallback(
    (id: number, minLimit = 200, force = false) => {
      const existing = filesRef.current.get(id);
      if (!force && existing) {
        if (existing.loading) return;
        if (existing.data && (existing.data.files.length >= minLimit || existing.data.files.length >= existing.data.total_files)) return;
      }
      const myScan = scanId;
      setFilesCache((prev) => {
        const next = new Map(prev);
        const cur = prev.get(id);
        next.set(id, { data: cur?.data, shown: cur?.shown ?? INLINE_FILE_PAGE, loading: true, error: undefined });
        return next;
      });
      api
        .folderFiles(id, minLimit)
        .then((data) => {
          if (scanId !== myScan) return;
          setFilesCache((prev) => {
            const next = new Map(prev);
            const cur = prev.get(id);
            next.set(id, { data, shown: cur?.shown ?? INLINE_FILE_PAGE, loading: false });
            return next;
          });
        })
        .catch((e) => {
          if (scanId !== myScan) return;
          setFilesCache((prev) => {
            const next = new Map(prev);
            const cur = prev.get(id);
            next.set(id, { data: cur?.data, shown: cur?.shown ?? INLINE_FILE_PAGE, loading: false, error: String(e) });
            return next;
          });
        });
    },
    [scanId],
  );

  // When sort/cat/age changes while folders are expanded, refetch their children under the new ranking.
  useEffect(() => {
    for (const k of expanded) {
      const id = folderIdFromKey(k);
      if (id != null && !childrenRef.current.has(id)) loadChildren(id);
    }
  }, [expanded, loadChildren]);

  // If zoomed into a leaf folder (no subfolders, only files), load its files automatically.
  useEffect(() => {
    if (isBrowseRoot && cwd !== 0 && cwdDetail && cwdDetail.folder.children === 0 && cwdDetail.folder.own_files > 0) {
      loadFiles(cwd);
    }
  }, [isBrowseRoot, cwd, cwdDetail, loadFiles]);

  const goUp = useCallback(() => {
    const crumbs = cwdDetail?.crumbs ?? [];
    if (cwd !== 0 && crumbs.length) enter(crumbs[crumbs.length - 1].id);
  }, [cwd, cwdDetail]);

  useEffect(() => {
    if (!browse) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, dialog, [role=dialog], [role=menu]")) return;
      if (e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft") || (e.metaKey && e.key === "ArrowUp")) {
        e.preventDefault();
        goUp();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [browse, goUp]);

  const query: Query = useMemo(
    () =>
      browse
        ? {
            // One level below the current folder; a search looks through everything below it.
            mode: "total",
            sort: effSort,
            cat: effSort === "cat" ? cat : undefined,
            within: cwd,
            min_depth: 1,
            max_depth: debounced ? undefined : 1,
            search: debounced || undefined,
            limit: age != null ? AGE_FETCH : 1000,
          }
        : {
            mode,
            sort: effSort,
            cat: effSort === "cat" ? cat : undefined,
            max_depth: atDepth != null ? atDepth : depth === "any" ? undefined : Number(depth),
            min_depth: atDepth ?? 1,
            search: debounced || undefined,
            limit: age != null ? AGE_FETCH : 300,
          },
    [browse, mode, effSort, cat, depth, atDepth, debounced, cwd, age],
  );

  useEffect(() => {
    let live = true;
    api
      .top(query)
      .then((r) => {
        if (!live) return;
        setError(null);
        let rows = r.rows;
        let matched = r.matched;
        let sum = r.matched_key_sum;
        let partial = false;
        if (age != null) {
          const ranked = applyAgeRank(r.rows, sort, cat, age);
          matched = ranked.matched;
          sum = ranked.sum;
          partial = r.matched > r.rows.length;
          rows = ranked.rows.slice(0, browse ? 1000 : 300);
        }
        setResult({ rows, matched, sum, partial });
        setSelected((s) => {
          const next = s != null && (browse || rows.some((x) => x.id === s)) ? s : browse ? null : (rows[0]?.id ?? null);
          setSelectedKey((prev) => (prev && next === s ? prev : next != null ? folderKey(next) : null));
          return next;
        });
      })
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [query, scanId, retry]);

  // Bring a folder picked on another tab into view once its row exists.
  useEffect(() => {
    if (scrollTo.current == null || !result) return;
    const at = result.rows.findIndex((r) => r.id === scrollTo.current);
    scrollTo.current = null;
    if (at >= 0) listRef.current?.querySelectorAll<HTMLElement>("[role=option], [role=treeitem]")[at]?.scrollIntoView({ block: "center" });
  }, [result]);

  useEffect(() => {
    if (result) {
      const t = setTimeout(() => setStagger(false), 900);
      return () => clearTimeout(t);
    }
  }, [result]);

  // The details panel shows the picked folder, or in browse mode the folder you are in.
  const detailId = selected ?? (browse ? cwd : null);
  useEffect(() => {
    if (detailId == null) return setDetail(null);
    let live = true;
    api
      .detail(detailId)
      .then((d) => live && setDetail(d))
      .catch(() => live && setDetail(null));
    return () => {
      live = false;
    };
  }, [detailId, scanId]);

  const rank = RANK_OPTIONS.find((o) => o.value === effSort) ?? RANK_OPTIONS[0];
  const counting = !!rank.count && age == null;
  const rows = result?.rows ?? [];
  const cwdSize = cwdDetail?.folder.size ?? summary.total;
  const fmtKey = (f: FolderRow) => (counting ? int(f.key) : bytes(f.key));

  const rootShareBase = counting
    ? browse
      ? (cwdDetail?.folder.files ?? summary.files)
      : summary.files
    : browse
      ? cwdSize
      : summary.total;
  const showLoose = age == null && (effSort === "size" || effSort === "files");
  const treeItems: TreeItem[] = useMemo(
    () =>
      result
        ? flattenTree({
            isBrowseRoot,
            cwd,
            cwdFolder: cwdDetail?.folder ?? null,
            rootRows: rows,
            rootShareBase,
            counting,
            showLoose,
            expanded,
            childrenCache,
            filesCache,
          })
        : [],
    [result, isBrowseRoot, cwd, cwdDetail, rows, rootShareBase, counting, showLoose, expanded, childrenCache, filesCache],
  );

  const toggleFolder = useCallback(
    (rowKey: string, f: FolderRow, forceOpen?: boolean) => {
      const isOpen = expanded.has(rowKey);
      const nextOpen = forceOpen ?? !isOpen;
      if (nextOpen === isOpen) return;
      setExpanded((prev) => {
        const next = new Set(prev);
        if (nextOpen) next.add(rowKey);
        else next.delete(rowKey);
        return next;
      });
      if (nextOpen) {
        if (f.children > 0) loadChildren(f.id);
        else if (f.own_files > 0) loadFiles(f.id);
      }
    },
    [expanded, loadChildren, loadFiles],
  );

  const toggleFilesGroup = useCallback(
    (rowKey: string, folderId: number, forceOpen?: boolean) => {
      const isOpen = expanded.has(rowKey);
      const nextOpen = forceOpen ?? !isOpen;
      if (nextOpen === isOpen) return;
      setExpanded((prev) => {
        const next = new Set(prev);
        if (nextOpen) next.add(rowKey);
        else next.delete(rowKey);
        return next;
      });
      if (nextOpen) loadFiles(folderId);
    },
    [expanded, loadFiles],
  );

  const showMoreFiles = useCallback(
    (folderId: number) => {
      const cur = filesRef.current.get(folderId);
      const nextShown = (cur?.shown ?? INLINE_FILE_PAGE) + INLINE_FILE_STEP;
      setFilesCache((prev) => {
        const next = new Map(prev);
        const entry = prev.get(folderId);
        if (entry) next.set(folderId, { ...entry, shown: nextShown });
        return next;
      });
      if (cur?.data && cur.data.files.length < nextShown && cur.data.files.length < cur.data.total_files) {
        loadFiles(folderId, Math.min(cur.data.total_files, nextShown + INLINE_FILE_STEP));
      }
    },
    [loadFiles],
  );

  const clickTreeFolder = (item: Extract<TreeItem, { kind: "folder" }>) => {
    const wasSelected = selectedKey === item.rowKey;
    setSelectedKey(item.rowKey);
    setSelected(item.folder.id);
    if (!item.canExpand) return;
    if (!item.expanded) toggleFolder(item.rowKey, item.folder, true);
    else if (wasSelected) toggleFolder(item.rowKey, item.folder, false);
  };

  const clickFilesGroup = (item: Extract<TreeItem, { kind: "files-group" }>) => {
    setSelectedKey(item.rowKey);
    setSelected(item.folder.id);
    toggleFilesGroup(item.rowKey, item.folder.id);
  };

  // The named question the controls match exactly, if any.
  const activeQuestion = age == null && atDepth == null && !fromGrowth && sort !== "cat" && depth === "any" ? QUESTIONS.find((q) => q.mode === mode && q.sort === sort)?.id : undefined;
  const filterParts = [sort === "cat" ? CATS[cat].name : null, age != null ? `last modified ${AGE_WORDS[age]}` : null, atDepth != null ? `Depth ${atDepth}` : null].filter((x): x is string => !!x);
  const filterLabel = filterParts.length ? filterParts.join(" · ").replace(/^./, (c) => c.toUpperCase()) : null;
  const unit =
    age != null
      ? `${sort === "cat" ? `${CATS[cat].name.toLowerCase()} ` : ""}last modified ${AGE_WORDS[age]}`
      : sort === "cat"
        ? `of ${CATS[cat].name.toLowerCase()}`
        : rank.unit;
  const questionHelp = activeQuestion ? QUESTIONS.find((q) => q.id === activeQuestion)?.help : sort === "cat" ? TYPE_HELP : undefined;

  const focusRowAt = (index: number) => {
    listRef.current?.querySelectorAll<HTMLElement>("[role=treeitem]")?.[index]?.focus();
  };

  const selectTreeItem = (item: TreeItem, index: number) => {
    setSelectedKey(item.rowKey);
    if (item.kind === "folder" || item.kind === "files-group") setSelected(item.folder.id);
    else setSelected(item.folderId);
    focusRowAt(index);
  };

  const onListKey = (e: React.KeyboardEvent) => {
    if (!treeItems.length) return;
    const at = Math.max(0, treeItems.findIndex((it) => it.rowKey === selectedKey));
    const cur = treeItems[at];
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
      const next =
        e.key === "ArrowDown" ? Math.min(treeItems.length - 1, at + 1)
        : e.key === "ArrowUp" ? Math.max(0, at - 1)
        : e.key === "Home" ? 0
        : treeItems.length - 1;
      e.preventDefault();
      selectTreeItem(treeItems[next], next);
    } else if (e.key === "ArrowRight" && cur) {
      e.preventDefault();
      if (cur.kind === "folder" && cur.canExpand) {
        if (!cur.expanded) toggleFolder(cur.rowKey, cur.folder, true);
        else if (at + 1 < treeItems.length && treeItems[at + 1].parentRowKey === cur.rowKey) selectTreeItem(treeItems[at + 1], at + 1);
      } else if (cur.kind === "files-group") {
        if (!cur.expanded) toggleFilesGroup(cur.rowKey, cur.folder.id, true);
        else if (at + 1 < treeItems.length && treeItems[at + 1].parentRowKey === cur.rowKey) selectTreeItem(treeItems[at + 1], at + 1);
      }
    } else if (e.key === "ArrowLeft" && cur) {
      e.preventDefault();
      if (cur.kind === "folder" && cur.expanded) {
        toggleFolder(cur.rowKey, cur.folder, false);
      } else if (cur.kind === "files-group" && cur.expanded) {
        toggleFilesGroup(cur.rowKey, cur.folder.id, false);
      } else if (cur.parentRowKey) {
        const parentIdx = treeItems.findIndex((it) => it.rowKey === cur.parentRowKey);
        if (parentIdx >= 0) selectTreeItem(treeItems[parentIdx], parentIdx);
      }
    } else if (e.key === "Enter" && cur) {
      e.preventDefault();
      if (cur.kind === "folder") {
        if (e.shiftKey) enter(cur.folder.id);
        else if (cur.canExpand) toggleFolder(cur.rowKey, cur.folder);
      } else if (cur.kind === "files-group") {
        toggleFilesGroup(cur.rowKey, cur.folder.id);
      } else if (cur.kind === "file" && inTauri) {
        void openPath(cur.file.path).catch(() => {});
      } else if (cur.kind === "status" && cur.status === "more") {
        showMoreFiles(cur.folderId);
      }
    }
  };

  const clearSearch = () => {
    setSearch("");
    setDebounced("");
    searchRef.current?.focus();
  };

  const showDetail = shown("detail");
  const isEmptyTree = result != null && treeItems.length === 0;

  return (
    <div className={`folders-layout${showDetail ? "" : " no-detail"}`}>
      <div style={{ minWidth: 0 }}>
        <div className="questions" role="group" aria-label="What to look for">
          {QUESTIONS.map((q) => (
            <button key={q.id} type="button" className="question" aria-pressed={activeQuestion === q.id} title={q.help} onClick={() => ask(q)}>
              {q.label}
            </button>
          ))}
          <DropdownMenu
            renderTrigger={(p) => (
              <button {...p} type="button" className="question" aria-pressed={sort === "cat"} title={TYPE_HELP}>
                By type <ChevronDownIcon size={14} />
              </button>
            )}
            items={CATS.map((c, i) => ({
              label: c.name,
              endContent: <span className="num faint">{bytes(summary.cats[i])}</span>,
              isDisabled: !summary.cats[i],
              onClick: () => {
                ask({ mode: "hotspot", sort: "cat" });
                setCat(i);
              },
            }))}
            menuWidth={240}
            menuMaxHeight={420}
          />
        </div>
        {level === "simple" && questionHelp && <p className="panel-sub question-help">{questionHelp}</p>}

        <div className="controls">
          <div className="search-box">
            <TextInput
              ref={searchRef}
              label="Search folder names"
              isLabelHidden
              size="sm"
              value={search}
              onChange={setSearch}
              placeholder={browse && cwd !== 0 ? "Search everything below this folder" : "Search folder names"}
              autoComplete="off"
              hasSpellCheck={false}
            />
          </div>
          <button type="button" className="link-btn more-btn" aria-expanded={moreOpen} aria-controls="folder-options" onClick={() => setMoreOpen((o) => !o)}>
            More options
            <ChevronDownIcon size={14} style={{ transform: moreOpen ? "rotate(180deg)" : undefined }} />
          </button>
        </div>
        {moreOpen && (
          <div className="controls more-options" id="folder-options">
            <div>
              <span className="control-label">Show</span>
              <SegmentedControl label="Show" size="sm" value={mode} onChange={(v) => setMode(v as ShowMode)}>
                {SHOW_OPTIONS.map((o) => (
                  <SegmentedControlItem key={o.value} value={o.value} label={o.label} />
                ))}
              </SegmentedControl>
            </div>
            <div>
              <span className="control-label">Rank by</span>
              <SegmentedControl label="Rank by" size="sm" value={effSort} onChange={(v) => setSort(v as Sort)}>
                {RANK_OPTIONS.filter((o) => openedOk || (o.value !== "notopened" && o.value !== "unopened")).map((o) => (
                  <SegmentedControlItem key={o.value} value={o.value} label={o.label} />
                ))}
              </SegmentedControl>
            </div>
            {(effSort === "notopened" || effSort === "unopened") && openedNote(summary) && (
              <span className="faint" style={{ alignSelf: "end" }}>{openedNote(summary)}</span>
            )}
            {!openedOk && summary.used_sources.length > 0 && (
              <span className="faint" style={{ alignSelf: "end" }} title={noOpenedReason(summary)}>
                Not-opened rankings are hidden: {noOpenedReason(summary)}
              </span>
            )}
            {sort === "cat" && (
              <div>
                <label className="control-label" htmlFor="type-select">
                  Type
                </label>
                <select id="type-select" className="native-select" value={cat} onChange={(e) => setCat(Number(e.target.value))}>
                  {CATS.map((c, i) => (
                    <option key={c.name} value={i}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {!browse && (
              <div>
                <span className="control-label">Depth</span>
                <SegmentedControl label="Depth" size="sm" value={depth} onChange={setDepth}>
                  <SegmentedControlItem value="any" label="Any" />
                  <SegmentedControlItem value="1" label="1" />
                  <SegmentedControlItem value="2" label="1–2" />
                  <SegmentedControlItem value="4" label="1–4" />
                </SegmentedControl>
              </div>
            )}
            <div>
              <span className="control-label">Colour by</span>
              <SegmentedControl label="Colour by" size="sm" value={colorBy} onChange={(v) => setColorBy(v as ColorBy)}>
                <SegmentedControlItem value="type" label="Type" />
                <SegmentedControlItem value="age" label="Age" />
              </SegmentedControl>
            </div>
          </div>
        )}

        {(filterLabel || fromGrowth) && (
          <div className="chips" role="group" aria-label="Filters">
            {filterLabel && (
              <span className="chip">
                {filterLabel}
                <button type="button" className="chip-x" aria-label={`Remove filter: ${filterLabel}`} title="Remove filter" onClick={clearFilter}>
                  <XIcon size={14} />
                </button>
              </span>
            )}
            {fromGrowth && (
              <span className="chip">
                <bdi dir="auto">{fromGrowth.name}</bdi>
                {" · "}
                {fromGrowth.missing ? "no longer in this scan" : `${fromGrowth.delta >= 0 ? "grew" : "shrank"} ${bytes(Math.abs(fromGrowth.delta))}`}
                <button type="button" className="chip-x" aria-label={`Remove filter: ${fromGrowth.name}`} title="Back to the top" onClick={() => enter(0)}>
                  <XIcon size={14} />
                </button>
              </span>
            )}
          </div>
        )}

        {browse && (
          <nav className="path-bar" aria-label="Current folder">
            {[...(cwdDetail?.crumbs ?? []), ...(cwdDetail ? [{ id: cwdDetail.folder.id, name: cwdDetail.folder.name }] : [])].map((c, i, all) => (
              <span key={c.id} className="path-seg">
                {i > 0 && <span className="faint" aria-hidden="true">›</span>}
                {i === all.length - 1 ? (
                  <b title={c.name} {...(cwdDetail && cwd !== 0 ? folderAttrs(cwdDetail.folder, bytes(cwdDetail.folder.size)) : {})}>
                    <bdi dir="auto">{c.name.replace(/[\\/]$/, "") || c.name}</bdi>
                  </b>
                ) : (
                  <button onClick={() => enter(c.id)} title={c.name}>
                    <bdi dir="auto">{c.name.replace(/[\\/]$/, "") || c.name}</bdi>
                  </button>
                )}
              </span>
            ))}
          </nav>
        )}

        {hiddenCats.length > 0 && (
          <div className="filter-pill num">
            <span>Hiding {plural(hiddenCats.length, "file type")}: totals leave them out, folder sizes don’t.</span>
            <button className="link-btn" onClick={showAllCats}>Show all</button>
          </div>
        )}

        <div className="result-line num" aria-live="polite">
          {result && (
            <>
              <span>
                {isBrowseRoot && rows.length === 0 && cwdDetail && cwdDetail.folder.own_files > 0 ? (
                  <b>{plural(cwdDetail.folder.own_files, "file")}</b>
                ) : (
                  <>
                    <b>{plural(result.matched, "folder")}</b>
                    {debounced ? (browse ? " below here" : " in the whole scan") : ""}
                  </>
                )}
              </span>
              {browse && age == null && sort === "size" ? (
                <span>
                  <b>{bytes(cwdSize)}</b> in total · share is % of parent
                </span>
              ) : (
                <span>
                  <b>{counting ? int(result.sum) : bytes(result.sum)}</b> {unit} · share is % of {browse ? "parent" : "the scan"}
                </span>
              )}
              {expanded.size > 0 && (
                <button type="button" className="link-btn" onClick={() => setExpanded(new Set())}>
                  Collapse all
                </button>
              )}
              {browse && cwd !== 0 && (
                <span className="faint">
                  <kbd>Backspace</kbd> up
                </span>
              )}
              {!browse && (sort !== "size" || age != null) && <span className="faint">Only folders with a value are listed</span>}
              {age != null && sort === "cat" && (
                <span className="faint" title="The scan keeps each folder's split by type and its split by age, not the two combined, so this assumes they mix evenly inside a folder.">
                  Sizes are estimates
                </span>
              )}
              {result.partial && <span className="faint">From the {int(AGE_FETCH)} biggest matches</span>}
              {debounced && (
                <button className="link-btn" onClick={clearSearch}>
                  Clear search
                </button>
              )}
            </>
          )}
        </div>

        {error && (
          <div className="state-box">
            <Art figure={Plug} width={90} label="An unplugged cable" plate="var(--bg)" />
            <div className="error-line">{error}</div>
            <button className="link-btn" onClick={() => setRetry((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}
        {!error && (
          <div className="rows tree-rows" role="tree" aria-label="Folders" ref={listRef} onKeyDown={onListKey}>
            {!result && Array.from({ length: 10 }, (_, i) => <div key={i} className="row-skel" />)}
            {isEmptyTree && (
              <div className="state-box">
                <Art figure={QueryArt} width={110} label="A query with no results" plate="var(--surface)" />
                <span className="muted">{isBrowseRoot && !filterLabel ? "Empty folder" : "No folders match"}</span>
                {debounced && (
                  <button className="link-btn" onClick={clearSearch}>
                    Clear search
                  </button>
                )}
                {filterLabel && (
                  <button className="link-btn" onClick={clearFilter}>
                    Remove filter
                  </button>
                )}
              </div>
            )}

            {treeItems.map((item, i) => {
              const isSelected = selectedKey === item.rowKey;
              const tabIndex = isSelected || (selectedKey == null && i === 0) ? 0 : -1;
              const indentStyle = { "--depth": item.depth } as React.CSSProperties;

              if (item.kind === "folder") {
                const f = item.folder;
                const showPath = item.depth === 0 && !isBrowseRoot && f.path !== f.name;
                return (
                  <div
                    key={item.rowKey}
                    className={`row tree-row${item.depth > 0 ? " nested" : ""}${item.expanded ? " is-open" : ""}`}
                    role="treeitem"
                    aria-level={item.depth + 1}
                    aria-expanded={item.canExpand ? item.expanded : undefined}
                    aria-selected={isSelected}
                    tabIndex={tabIndex}
                    style={stagger && item.depth === 0 ? ({ "--i": i } as React.CSSProperties) : { animation: "none" }}
                    onClick={() => clickTreeFolder(item)}
                    onDoubleClick={() => enter(f.id)}
                    title={`${f.path}\nClick to ${item.canExpand ? (item.expanded ? "collapse" : "expand") : "inspect"} · Double-click to focus`}
                    {...folderAttrs(f, fmtKey(f))}
                  >
                    <span className="tree-cell">
                      {item.depth > 0 && <span className="tree-guides" style={indentStyle} aria-hidden="true" />}
                      {item.canExpand ? (
                        <button
                          type="button"
                          className="twist"
                          tabIndex={-1}
                          aria-label={item.expanded ? `Collapse ${f.name}` : `Expand ${f.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedKey(item.rowKey);
                            setSelected(f.id);
                            toggleFolder(item.rowKey, f);
                          }}
                        >
                          <ChevronRightIcon size={14} />
                        </button>
                      ) : (
                        <span className="twist-pad" aria-hidden="true" />
                      )}
                      <FolderIcon size={15} className="row-icon" />
                      <span className="who">
                        <span className="n"><bdi dir="auto">{f.name.trim() || "Untitled"}</bdi></span>
                        {showPath ? (
                          <span className="p" title={f.path}>
                            <bdi dir="auto">{f.path}</bdi>
                          </span>
                        ) : (
                          <span className="p files-count num">
                            {f.children > 0
                              ? `${plural(f.children, "folder")} · ${plural(f.files, "file")}`
                              : plural(f.files, "file")}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="barcell">
                      <span className="sizebar" style={{ width: `${Math.max(2, (f.key / item.scaleMax) * 100)}%` }}>
                        <SegBar
                          segs={colorBy === "type" ? catSegs(f, hiddenCats) : ageSegs(f, effSort === "notopened" || effSort === "unopened")}
                          height={10}
                          total={colorBy === "type" ? undefined : f.size}
                        />
                      </span>
                    </span>
                    <span className="size">{fmtKey(f)}</span>
                    <span className="share">
                      {counting ? pct(f.files, item.shareBase) : pct(f.key, item.shareBase)}
                    </span>
                  </div>
                );
              }

              if (item.kind === "files-group") {
                const val = counting ? item.count : item.bytes;
                return (
                  <div
                    key={item.rowKey}
                    className={`row tree-row files-group${item.depth > 0 ? " nested" : ""}${item.expanded ? " is-open" : ""}`}
                    role="treeitem"
                    aria-level={item.depth + 1}
                    aria-expanded={item.expanded}
                    aria-selected={isSelected}
                    tabIndex={tabIndex}
                    style={{ animation: "none" }}
                    onClick={() => clickFilesGroup(item)}
                    {...folderAttrs(item.folder, bytes(item.bytes))}
                  >
                    <span className="tree-cell">
                      {item.depth > 0 && <span className="tree-guides" style={indentStyle} aria-hidden="true" />}
                      <button
                        type="button"
                        className="twist"
                        tabIndex={-1}
                        aria-label={item.expanded ? "Hide files in this folder" : "Show files in this folder"}
                        onClick={(e) => {
                          e.stopPropagation();
                          clickFilesGroup(item);
                        }}
                      >
                        <ChevronRightIcon size={14} />
                      </button>
                      <FileIcon size={14} className="row-icon" />
                      <span className="who">
                        <span className="n muted">Files in this folder</span>
                        <span className="p files-count num">{plural(item.count, "file")}, directly inside</span>
                      </span>
                    </span>
                    <span className="barcell">
                      <span className="sizebar" style={{ width: `${Math.max(2, (val / item.scaleMax) * 100)}%`, background: "var(--files-here)", borderRadius: 4 }} />
                    </span>
                    <span className="size">{counting ? int(item.count) : bytes(item.bytes)}</span>
                    <span className="share">{pct(val, item.shareBase)}</span>
                  </div>
                );
              }

              if (item.kind === "file") {
                const file = item.file;
                const barColor = colorBy === "type" ? (CATS[file.cat]?.color ?? CATS[8].color) : AGES[fileAgeBucket(file.mtime)].color;
                return (
                  <div
                    key={item.rowKey}
                    className="row tree-row file-row nested"
                    role="treeitem"
                    aria-level={item.depth + 1}
                    aria-selected={isSelected}
                    tabIndex={tabIndex}
                    style={{ animation: "none" }}
                    onClick={() => {
                      setSelectedKey(item.rowKey);
                      setSelected(item.folderId);
                    }}
                    onDoubleClick={() => inTauri && void openPath(file.path).catch(() => {})}
                    title={`${file.path}${file.mtime ? `\nLast modified ${ago(file.mtime)}` : ""}`}
                    {...fileAttrs(file, bytes(file.size))}
                  >
                    <span className="tree-cell">
                      {item.depth > 0 && <span className="tree-guides" style={indentStyle} aria-hidden="true" />}
                      <span className="twist-pad" aria-hidden="true" />
                      <i className="file-dot" style={{ background: CATS[file.cat]?.color ?? CATS[8].color }} aria-hidden="true" />
                      <span className="who">
                        <span className="n"><bdi dir="auto">{file.name}</bdi></span>
                        <span className="p files-count num">
                          {CATS[file.cat]?.name ?? "Other"}
                          {file.mtime > 0 && <> · {ago(file.mtime)}</>}
                          {file.cloud && " · cloud only"}
                        </span>
                      </span>
                    </span>
                    <span className="barcell">
                      <span className="sizebar file-bar" style={{ width: `${Math.max(2, (file.size / item.scaleMax) * 100)}%`, background: barColor }} />
                    </span>
                    <span className="size">{bytes(file.size)}</span>
                    <span className="share">{file.cloud ? "cloud" : pct(file.size, item.shareBase)}</span>
                  </div>
                );
              }

              // Inline status row (loading / error / show more files)
              return (
                <div
                  key={item.rowKey}
                  className="row tree-row tree-status nested"
                  role="treeitem"
                  aria-level={item.depth + 1}
                  aria-selected={isSelected}
                  tabIndex={tabIndex}
                  style={{ animation: "none" }}
                  onClick={() => {
                    if (item.status === "more") showMoreFiles(item.folderId);
                    else if (item.status === "error") {
                      if (item.target === "files") loadFiles(item.folderId, 200, true);
                      else loadChildren(item.folderId, true);
                    }
                  }}
                >
                  <span className="tree-cell">
                    {item.depth > 0 && <span className="tree-guides" style={indentStyle} aria-hidden="true" />}
                    <span className="twist-pad" aria-hidden="true" />
                    {item.status === "loading" && <span className="faint">Loading…</span>}
                    {item.status === "error" && (
                      <span className="muted">
                        {item.message ?? "Couldn't read folder"} · <span className="link-inline">Try again</span>
                      </span>
                    )}
                    {item.status === "more" && (
                      <span className="link-inline num">
                        Show more files ({int(item.remaining ?? 0)} more)
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {shown("legend") &&
          (colorBy === "type" ? (
            <CatLegend />
          ) : (
            <div className="legend">
              {AGES.map((c) => (
                <span key={c.name}>
                  <i className="swatch" style={{ background: c.color }} />
                  {c.name}
                </span>
              ))}
            </div>
          ))}
      </div>

      {showDetail && (
        <FolderDetail
          detail={detail}
          total={summary.total}
          sources={summary.used_sources}
          scanId={scanId}
          files={detail ? filesCache.get(detail.folder.id) : undefined}
          onLoadFiles={loadFiles}
          onSelect={(id) => (browse ? enter(id) : setSelected(id))}
          onRankInside={(d) => enter(d.folder.id)}
          canEnter={!browse || detail?.folder.id !== cwd}
        />
      )}
    </div>
  );
}
