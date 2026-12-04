import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Plug, Query as QueryArt } from "@lucasmarkes/hairline/react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api, inTauri, type UsedSource, type Detail, type FolderRow, type Mode, type Query, type Sort, type Summary } from "../lib/api";
import { ago, bytes, int, pct, plural } from "../lib/format";
import { AGES, CATS } from "../lib/palette";
import { fileManager, isWindows, useShown, useUi, type WidgetDef } from "../lib/ui";
import { anyOpened, noOpenedReason, openedNote, openedUsable, reasonText, sourceFor } from "../lib/opened";
import { usePref } from "../lib/prefs";
import { ChevronDownIcon, XIcon } from "../lib/icons";
import { SegBar, type Seg } from "../charts/SegBar";
import { CatLegend } from "../components/ToggleLegend";
import { folderAttrs } from "../components/FolderMenu";
import { Art } from "../components/Art";
import { DownloadedFrom } from "../components/DownloadedFrom";

export const FOLDERS_WIDGETS: WidgetDef[] = [
  { id: "detail", label: "Folder details panel", group: "Lists", simple: true },
  { id: "legend", label: "Colour legend", group: "Charts", simple: true },
  { id: "d-figures", label: "Details: numbers", group: "Numbers", simple: true },
  { id: "d-type", label: "Details: file types", group: "Charts" },
  { id: "d-age", label: "Details: last modified", group: "Charts" },
  { id: "d-children", label: "Details: subfolders", group: "Lists", simple: true },
];

type ColorBy = "type" | "age";
/** "browse" walks the tree one level at a time, like a file manager; the others rank the whole scan. */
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
  { value: "browse", label: "Browse", title: "One level at a time, like a file manager" },
  { value: "hotspot", label: "Hotspots", title: "Folders where the space really sits" },
  { value: "total", label: "All folders", title: "Every folder in the scan, ranked" },
  { value: "own", label: "Directly inside", title: "Ranked by the files sitting directly in each folder, not in its subfolders" },
];

/** The named questions above the folder list. Each one sets Show and Rank by. */
export const QUESTIONS: { id: string; label: string; mode: ShowMode; sort: Sort; help: string }[] = [
  { id: "biggest", label: "Biggest", mode: "browse", sort: "size", help: "Your folders one level at a time, biggest first, like a file manager. Click a folder to go inside." },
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
  { id: "files", label: "Most files", mode: "browse", sort: "files", help: "Folders with the most files, one level at a time. Thousands of small files slow down copies and backups." },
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

function catSegs(f: FolderRow, hidden: number[]): Seg[] {
  return CATS.map((c, i) => ({
    value: hidden.includes(i) ? 0 : f.cat[i],
    color: c.color,
    tip: { title: c.name, rows: [["Size", bytes(f.cat[i])], ["Share", pct(f.cat[i], f.size)]] },
  }));
}

function ageSegs(f: FolderRow, opened = false): Seg[] {
  const by = opened ? f.used_age : f.age;
  return AGES.map((a, i) => ({
    value: by[i],
    color: a.color,
    tip: { title: `${opened ? "Last opened" : "Last modified"} ${a.name.toLowerCase()}`, rows: [["Size", bytes(by[i])], ["Share", pct(by[i], f.size)]] },
  }));
}

const samePath = (a: string, b: string) => {
  const norm = (p: string) => (isWindows ? p.toLowerCase() : p).replace(/(.)[\\/]+$/, "$1");
  return norm(a) === norm(b);
};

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
  // The folder being browsed; 0 is the scan root.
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
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollTo = useRef<number | null>(null);
  // Only the first render of a result set staggers in; refinements swap instantly.
  const [stagger, setStagger] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 150);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (searchNonce) searchRef.current?.focus();
  }, [searchNonce]);

  /** Go into a folder (browse mode). */
  const enter = (id: number) => {
    setMode("browse");
    setCwd(id);
    setSelected(null);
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
    if (q.mode !== "browse") setCwd(0);
    setSelected(select ?? null);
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
    }
    else if (intent.kind === "question") {
      const q = QUESTIONS.find((x) => x.id === intent.id);
      if (q) ask(q, intent.select);
    } else if (intent.kind === "filter") {
      // Where the bytes live (hotspots), ranked by the type picked, re-ranked here by the age picked.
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

  // A new scan starts browsing from its root again (not on first show: a chart may have just sent you inside a folder).
  const firstScan = useRef(scanId);
  useEffect(() => {
    if (firstScan.current === scanId) return;
    setCwd(0);
    setSelected(null);
  }, [scanId]);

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

  const goUp = () => {
    const crumbs = cwdDetail?.crumbs ?? [];
    if (cwd !== 0 && crumbs.length) enter(crumbs[crumbs.length - 1].id);
  };

  useEffect(() => {
    if (!browse) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, dialog, [role=dialog], [role=menu]")) return;
      if (e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft")) {
        e.preventDefault();
        goUp();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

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
          // Re-rank by bytes last modified in the picked range. With a type picked too, the
          // folder's bytes of that type are split by age in the folder's overall proportions:
          // the scan keeps each folder's split by type and by age, not the two combined.
          const keyOf = (f: FolderRow) => (sort === "cat" ? (f.size ? (f.cat[cat] * f.age[age]) / f.size : 0) : f.age[age]);
          const all = r.rows.map((f) => ({ ...f, key: keyOf(f) })).filter((f) => f.key > 0);
          all.sort((a, b) => b.key - a.key);
          matched = all.length;
          sum = all.reduce((a, f) => a + f.key, 0);
          partial = r.matched > r.rows.length;
          rows = all.slice(0, browse ? 1000 : 300);
        }
        setResult({ rows, matched, sum, partial });
        setSelected((s) => (s != null && rows.some((x) => x.id === s) ? s : browse ? null : (rows[0]?.id ?? null)));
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
    if (at >= 0) listRef.current?.querySelectorAll<HTMLElement>("[role=option]")[at]?.scrollIntoView({ block: "center" });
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
  const open = (f: FolderRow) => (browse && f.children > 0 ? enter(f.id) : setSelected(f.id));
  // Loose files directly in the browsed folder, shown as their own row, sorted in with the folders.
  const filesHere = browse && !debounced && sort === "size" && age == null && cwdDetail ? cwdDetail.folder.own_size : 0;
  const firstSmaller = rows.findIndex((r) => r.key < filesHere);
  const filesHereAt = filesHere > 0 ? (firstSmaller < 0 ? rows.length : firstSmaller) : -1;
  // Every bar shares one scale: the biggest row, folder or loose files.
  const topKey = Math.max(rows[0]?.key ?? 0, filesHere) || 1;
  const fmtKey = (f: FolderRow) => (counting ? int(f.key) : bytes(f.key));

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

  const onListKey = (e: React.KeyboardEvent) => {
    if (!rows.length) return;
    const at = Math.max(0, rows.findIndex((r) => r.id === selected));
    const next =
      e.key === "ArrowDown" ? Math.min(rows.length - 1, at + 1)
      : e.key === "ArrowUp" ? Math.max(0, at - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? rows.length - 1
      : null;
    if (next == null) return;
    e.preventDefault();
    setSelected(rows[next].id);
    listRef.current?.querySelectorAll<HTMLElement>("[role=option]")[next]?.focus();
  };

  const clearSearch = () => {
    setSearch("");
    setDebounced("");
    searchRef.current?.focus();
  };

  const FilesHereRow = () =>
    cwdDetail ? (
      <div className="row files-here" style={{ animation: "none" }} {...folderAttrs(cwdDetail.folder, bytes(filesHere))}>
        <span className="rank" />
        <span className="who">
          <span className="n muted">Files in this folder</span>
          <span className="p files-count num">{plural(cwdDetail.folder.own_files, "file")}, not in any subfolder</span>
        </span>
        <span className="barcell">
          <span className="sizebar" style={{ width: `${Math.max(2, (filesHere / topKey) * 100)}%`, background: "var(--files-here)", borderRadius: 4 }} />
        </span>
        <span className="size">{bytes(filesHere)}</span>
        <span className="share">{pct(filesHere, cwdSize)}</span>
      </div>
    ) : null;

  const showDetail = shown("detail");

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
                  <b title={c.name}><bdi dir="auto">{c.name.replace(/[\\/]$/, "") || c.name}</bdi></b>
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
                <b>{plural(result.matched, "folder")}</b>
                {debounced ? (browse ? " below here" : " in the whole scan") : ""}
              </span>
              {browse && age == null && sort === "size" ? (
                <span>
                  <b>{bytes(cwdSize)}</b> in total · share is % of this folder
                </span>
              ) : (
                <span>
                  <b>{counting ? int(result.sum) : bytes(result.sum)}</b> {unit} · share is % of {browse ? "this folder" : "the scan"}
                </span>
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
          <div className="rows" role="listbox" aria-label="Folders" ref={listRef} onKeyDown={onListKey}>
            {!result && Array.from({ length: 10 }, (_, i) => <div key={i} className="row-skel" />)}
            {result && rows.length === 0 && (
              <div className="state-box">
                <Art figure={QueryArt} width={110} label="A query with no results" plate="var(--surface)" />
                <span className="muted">{browse && !debounced && !filterLabel ? "No subfolders" : "No folders match"}</span>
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
            {rows.map((f, i) => [
              i === filesHereAt && <FilesHereRow key="files-here" />,
              <button
                key={f.id}
                className="row"
                role="option"
                aria-selected={selected === f.id}
                tabIndex={selected === f.id || (selected == null && i === 0) ? 0 : -1}
                style={stagger ? ({ "--i": i } as React.CSSProperties) : { animation: "none" }}
                onClick={() => open(f)}
                onDoubleClick={() => !browse && enter(f.id)}
                title={browse && f.children > 0 ? `Open ${f.name}\n${f.path}` : f.path}
                {...folderAttrs(f, fmtKey(f))}
              >
                <span className="rank">{i + 1}</span>
                <span className="who">
                  <span className="n"><bdi dir="auto">{f.name.trim() || "Untitled"}</bdi></span>
                  {f.path !== f.name && (
                    <span className="p" title={f.path}>
                      <bdi dir="auto">{browse && !debounced ? `${plural(f.children, "folder")} · ${plural(f.files, "file")}` : f.path}</bdi>
                    </span>
                  )}
                </span>
                <span className="barcell">
                  <span className="sizebar" style={{ width: `${Math.max(2, (f.key / topKey) * 100)}%` }}>
                    <SegBar segs={colorBy === "type" ? catSegs(f, hiddenCats) : ageSegs(f, effSort === "notopened" || effSort === "unopened")} height={10} total={colorBy === "type" ? undefined : f.size} />
                  </span>
                </span>
                <span className="size">{fmtKey(f)}</span>
                <span className="share">
                  {counting ? pct(f.files, browse ? (cwdDetail?.folder.files ?? summary.files) : summary.files) : pct(f.key, browse ? cwdSize : summary.total)}
                </span>
              </button>,
            ])}
            {filesHereAt === rows.length && <FilesHereRow />}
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
        <DetailPanel
          detail={detail}
          total={summary.total}
          sources={summary.used_sources}
          scanId={scanId}
          onSelect={(id) => (browse ? enter(id) : setSelected(id))}
          onRankInside={(d) => enter(d.folder.id)}
          canEnter={!browse || detail?.folder.id !== cwd}
        />
      )}
    </div>
  );
}

function DetailPanel({
  detail,
  total,
  sources,
  scanId,
  onSelect,
  onRankInside,
  canEnter,
}: {
  detail: Detail | null;
  total: number;
  sources: UsedSource[];
  scanId: number;
  onSelect: (id: number) => void;
  onRankInside: (d: Detail) => void;
  canEnter: boolean;
}) {
  const shown = useShown("folders");
  const { hiddenCats } = useUi();
  if (!detail)
    return (
      <aside className="panel detail" aria-busy="true">
        <div className="skel" style={{ height: 44 }} />
        <div className="skel" style={{ height: 96 }} />
        <div className="skel" style={{ height: 40 }} />
        <div className="skel" style={{ height: 40 }} />
        <div className="skel" style={{ height: 180 }} />
      </aside>
    );
  const f = detail.folder;
  const kidMax = detail.children[0]?.size || 1;
  const old = f.age[4] + f.age[5];
  const unchanged = f.newest > 0 && Date.now() / 1000 - f.newest > 365 * 86400;
  const opened = openedUsable(sources, f.path);
  const unopened = opened && f.newest_used > 0 && Date.now() / 1000 - f.newest_used > 365 * 86400;
  const source = sourceFor(sources, f.path);
  const topCats = CATS.map((c, i) => ({ ...c, i, v: f.cat[i] }))
    .filter((c) => c.v > 0 && !hiddenCats.includes(c.i))
    .sort((a, b) => b.v - a.v)
    .slice(0, 4);
  return (
    <aside className="panel detail" aria-label="Folder details" {...folderAttrs(f, bytes(f.size))}>
      <div>
        <nav className="crumbs" aria-label="Path">
          {detail.crumbs.map((c, i) => (
            <span key={c.id}>
              {i > 0 && <span aria-hidden="true">› </span>}
              <button onClick={() => onSelect(c.id)} title={c.name}><bdi dir="auto">{c.name.replace(/[\\/]$/, "") || c.name}</bdi></button>
            </span>
          ))}
        </nav>
        <div className="detail-title"><bdi dir="auto">{f.name}</bdi></div>
      </div>

      {shown("d-figures") && (
        <div className="mini-figs">
          <div>
            <div className="value">{bytes(f.size)}</div>
            <div className="label">{pct(f.size, total)} of scan</div>
          </div>
          <div>
            <div className="value">{int(f.files)}</div>
            <div className="label">{f.files === 1 ? "file" : "files"}</div>
          </div>
          <div>
            <div className="value">{int(f.dirs)}</div>
            <div className="label">{f.dirs === 1 ? "subfolder" : "subfolders"}</div>
          </div>
          <div>
            <div className="value">{bytes(f.own_size)}</div>
            <div className="label">directly inside</div>
          </div>
          <div title="Bytes in files last changed over a year ago">
            <div className="value">{bytes(old)}</div>
            <div className="label">in old files</div>
          </div>
          <div title="The most recent change to any file anywhere inside this folder">
            <div className="value" style={{ fontSize: 15 }}>
              {f.newest ? ago(f.newest) : "never"}
            </div>
            <div className="label">{unchanged ? "last change inside · not changed in a year" : "last change inside"}</div>
          </div>
          {opened && (
            <div title={source ? `${reasonText(source)}${source.kind === "partial" ? ` From ${pct(source.coverage, 1)} of files.` : ""}` : "Newest open of any file inside this folder"}>
              <div className="value" style={{ fontSize: 15 }}>
                {f.newest_used ? ago(f.newest_used) : "never"}
              </div>
              <div className="label">
                {unopened ? "not opened in a year" : "last opened"}
                {source?.kind === "partial" && <> · from {pct(source.coverage, 1)} of files</>}
              </div>
            </div>
          )}
        </div>
      )}

      {shown("d-type") && (
        <div>
          <h3 className="sub-h">File types in this folder</h3>
          <SegBar segs={catSegs(f, hiddenCats)} height={14} />
          <div className="legend">
            {topCats.map((c) => (
              <span key={c.name}>
                <i className="swatch" style={{ background: c.color }} aria-hidden="true" />
                {c.name} <span className="num faint">{pct(c.v, f.size)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {shown("d-age") && (
        <div>
          <h3 className="sub-h">Last modified in this folder</h3>
          <SegBar segs={ageSegs(f)} height={14} />
          <div className="legend">
            {AGES.map((a, i) =>
              f.age[i] / (f.size || 1) >= 0.05 ? (
                <span key={a.name}>
                  <i className="swatch" style={{ background: a.color }} aria-hidden="true" />
                  {a.short} <span className="num faint">{pct(f.age[i], f.size)}</span>
                </span>
              ) : null,
            )}
          </div>
        </div>
      )}

      {shown("d-children") && detail.children.length > 0 && (
        <div>
          <h3 className="sub-h">
            Subfolders <span className="num faint">{plural(f.children, "subfolder")}</span>
          </h3>
          <div className="kids">
            {detail.children.map((k) => (
              <button key={k.id} className="kid" onClick={() => onSelect(k.id)} title={k.path} {...folderAttrs(k, bytes(k.size))}>
                <span className="n"><bdi dir="auto">{k.name}</bdi></span>
                <span className="v">{bytes(k.size)}</span>
                <span className="b" style={{ width: `${Math.max(1, (k.size / kidMax) * 100)}%` }} />
              </button>
            ))}
          </div>
        </div>
      )}

      <DownloadedFrom folderId={f.id} scanId={scanId} />

      <div className="actions">
        {inTauri && <Button label={`Show in ${fileManager}`} variant="primary" size="sm" onClick={() => revealItemInDir(f.path)} />}
        {f.children > 0 && canEnter && <Button label="Open here" variant="secondary" size="sm" onClick={() => onRankInside(detail)} />}
      </div>
    </aside>
  );
}
