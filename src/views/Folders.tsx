import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Plug, Query as QueryArt } from "@lucasmarkes/hairline/react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api, inTauri, type UsedSource, type Detail, type FolderRow, type Mode, type Query, type Sort, type Summary } from "../lib/api";
import { ago, bytes, int, pct, plural } from "../lib/format";
import { AGES, CATS } from "../lib/palette";
import { fileManager, useShownLevel, useUi, type WidgetDef } from "../lib/ui";
import { anyOpened, noOpenedReason, openedNote, openedUsable, reasonText, sourceFor } from "../lib/opened";
import { usePref } from "../lib/prefs";
import { SegBar, type Seg } from "../charts/SegBar";
import { CatLegend } from "../components/ToggleLegend";
import { folderAttrs } from "../components/FolderMenu";
import { Art } from "../components/Art";
import { DownloadedFrom } from "../components/DownloadedFrom";

export const FOLDERS_WIDGETS: WidgetDef[] = [
  { id: "detail", label: "Folder details panel", group: "Lists" },
  { id: "legend", label: "Colour legend", group: "Charts" },
  { id: "d-figures", label: "Details: numbers", group: "Numbers" },
  { id: "d-type", label: "Details: file types", group: "Charts" },
  { id: "d-age", label: "Details: last modified", group: "Charts" },
  { id: "d-children", label: "Details: subfolders", group: "Lists" },
];

/** Widgets shown in Essentials mode. Advanced ranking stays under All. */
const FOLDERS_ESSENTIALS = ["detail", "legend", "d-figures", "d-children"];

type ColorBy = "type" | "age";
/** "browse" walks the tree one level at a time, like a file manager; the others rank the whole scan. */
type ShowMode = "browse" | Mode;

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

const SORT_UNIT: Record<Sort, string> = { size: "", cold: "in old files", dormant: "dormant", files: "files", cat: "", notopened: "in files not opened in a year", unopened: "in folders not opened in a year" };

export function Folders({
  summary,
  scanId,
  focus,
  searchNonce,
  rankInside,
}: {
  summary: Summary;
  scanId: number;
  focus: { id: number; nonce: number } | null;
  searchNonce: number;
  rankInside: { id: number; name: string; nonce: number } | null;
}) {
  const shown = useShownLevel("folders", FOLDERS_ESSENTIALS);
  const { hiddenCats, showAllCats, level } = useUi();
  const essentials = level === "essentials";
  const [mode, setMode] = usePref<ShowMode>("folders-mode", "browse");
  // Essentials locks the advanced ranking matrix to Browse by size.
  const effMode: ShowMode = essentials ? "browse" : mode;
  const browse = effMode === "browse";
  // The folder being browsed; 0 is the scan root.
  const [cwd, setCwd] = useState(0);
  const [cwdDetail, setCwdDetail] = useState<Detail | null>(null);
  const [sort, setSort] = useState<Sort>("size");
  const openedOk = anyOpened(summary);
  const effSort: Sort = essentials || (!openedOk && (sort === "notopened" || sort === "unopened")) ? "size" : sort;
  const [cat, setCat] = useState(0);
  const [depth, setDepth] = useState("any");
  const [colorBy, setColorBy] = useState<ColorBy>("type");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [result, setResult] = useState<{ rows: FolderRow[]; matched: number; sum: number } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Only the first render of a result set staggers in; refinements swap instantly.
  const [stagger, setStagger] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 150);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (searchNonce) searchRef.current?.focus();
  }, [searchNonce]);

  /** Go into a folder (browse mode). Never clobbers the user's All-mode ranking. */
  const enter = (id: number) => {
    if (!essentials) setMode("browse");
    setCwd(id);
    setSelected(null);
    setSearch("");
    setDebounced("");
  };

  useEffect(() => {
    if (focus) enter(focus.id);
  }, [focus]);

  useEffect(() => {
    if (rankInside) enter(rankInside.id);
  }, [rankInside]);

  // A new scan starts browsing from its root again.
  useEffect(() => {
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
      if ((e.target as HTMLElement).closest("input, textarea, select, dialog")) return;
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
            limit: 1000,
          }
        : {
            mode: effMode,
            sort: effSort,
            cat: effSort === "cat" ? cat : undefined,
            max_depth: depth === "any" ? undefined : Number(depth),
            min_depth: 1,
            search: debounced || undefined,
            limit: 300,
          },
    [browse, effMode, effSort, cat, depth, debounced, cwd],
  );

  useEffect(() => {
    let live = true;
    api
      .top(query)
      .then((r) => {
        if (!live) return;
        setError(null);
        setResult({ rows: r.rows, matched: r.matched, sum: r.matched_key_sum });
        setSelected((s) => (s != null && r.rows.some((x) => x.id === s) ? s : browse ? null : (r.rows[0]?.id ?? null)));
      })
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [query, scanId, retry]);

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

  const rows = result?.rows ?? [];
  const cwdSize = cwdDetail?.folder.size ?? summary.total;
  const open = (f: FolderRow) => (browse && f.children > 0 ? enter(f.id) : setSelected(f.id));
  // Loose files directly in the browsed folder, shown as their own row, sorted in with the folders.
  const filesHere = browse && !debounced && effSort === "size" && cwdDetail ? cwdDetail.folder.own_size : 0;
  const firstSmaller = rows.findIndex((r) => r.key < filesHere);
  const filesHereAt = filesHere > 0 ? (firstSmaller < 0 ? rows.length : firstSmaller) : -1;
  // Every bar shares one scale: the biggest row, folder or loose files.
  const topKey = Math.max(rows[0]?.key ?? 0, filesHere) || 1;
  const fmtKey = (f: FolderRow) => (effSort === "files" ? int(f.key) : bytes(f.key));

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
        <div className="controls">
          {essentials ? (
            <p className="panel-sub" style={{ flexBasis: "100%", margin: 0 }}>
              Browsing biggest first. Switch to <b>All</b> above for Hotspots, Dormant, Old files and the rest.
            </p>
          ) : (
            <>
              <div>
                <span className="control-label">Show</span>
                <SegmentedControl label="Show" size="sm" value={effMode} onChange={(v) => setMode(v as ShowMode)}>
                  <SegmentedControlItem value="browse" label="Browse" />
                  <SegmentedControlItem value="hotspot" label="Hotspots" />
                  <SegmentedControlItem value="total" label="All folders" />
                  <SegmentedControlItem value="own" label="Direct files" />
                </SegmentedControl>
              </div>
              <div>
                <span className="control-label">Rank by</span>
                <SegmentedControl label="Rank by" size="sm" value={effSort} onChange={(v) => setSort(v as Sort)}>
                  <SegmentedControlItem value="size" label="Size" />
                  <SegmentedControlItem value="dormant" label="Dormant" />
                  <SegmentedControlItem value="cold" label="Old files" />
                  {openedOk && <SegmentedControlItem value="notopened" label="Not opened" />}
                  {openedOk && <SegmentedControlItem value="unopened" label="Unopened folders" />}
                  <SegmentedControlItem value="files" label="Files" />
                  <SegmentedControlItem value="cat" label="Type" />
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
              {effSort === "cat" && (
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
              {!browse && <div>
                <span className="control-label">Depth</span>
                <SegmentedControl label="Depth" size="sm" value={depth} onChange={setDepth}>
                  <SegmentedControlItem value="any" label="Any" />
                  <SegmentedControlItem value="1" label="1" />
                  <SegmentedControlItem value="2" label="≤2" />
                  <SegmentedControlItem value="4" label="≤4" />
                </SegmentedControl>
              </div>}
              <div>
                <span className="control-label">Colour</span>
                <SegmentedControl label="Colour by" size="sm" value={colorBy} onChange={(v) => setColorBy(v as ColorBy)}>
                  <SegmentedControlItem value="type" label="Type" />
                  <SegmentedControlItem value="age" label="Age" />
                </SegmentedControl>
              </div>
            </>
          )}
          <div className="search-box">
            <span className="control-label">Search</span>
            <TextInput ref={searchRef} label="Search folder names" isLabelHidden size="sm" value={search} onChange={setSearch} placeholder={browse && cwd !== 0 ? "Search everything below this folder" : "Folder name"} autoComplete="off" hasSpellCheck={false} />
          </div>
        </div>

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
            <span>Hiding {plural(hiddenCats.length, "file type")} — totals skip them, folder sizes don’t.</span>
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
              {browse ? (
                <span>
                  <b>{bytes(cwdSize)}</b> in total · share is % of this folder
                </span>
              ) : (
                <span>
                  <b>{effSort === "files" ? int(result.sum) : bytes(result.sum)}</b> {SORT_UNIT[effSort]} · share is % of the scan
                </span>
              )}
              {browse && cwd !== 0 && (
                <span className="faint">
                  <kbd>Backspace</kbd> up
                </span>
              )}
              {!browse && effSort !== "size" && (
                <span className="faint">Only folders with a value are listed</span>
              )}
              {debounced && (
                <button className="link-btn" onClick={() => { setSearch(""); setDebounced(""); searchRef.current?.focus(); }}>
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
                <span className="muted">{browse && !debounced ? "No subfolders" : "No folders match"}</span>
                {debounced && (
                  <button className="link-btn" onClick={() => { setSearch(""); setDebounced(""); searchRef.current?.focus(); }}>
                    Clear search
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
                  {effSort === "files" ? pct(f.files, browse ? (cwdDetail?.folder.files ?? summary.files) : summary.files) : pct(f.key, browse ? cwdSize : summary.total)}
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
  const shown = useShownLevel("folders", FOLDERS_ESSENTIALS);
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
  const dormant = f.newest > 0 && Date.now() / 1000 - f.newest > 365 * 86400;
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
          <div title="Bytes in files unchanged for over a year">
            <div className="value">{bytes(old)}</div>
            <div className="label">old files 1y+</div>
          </div>
          <div title="Newest write to any file inside this folder">
            <div className="value" style={{ fontSize: 15 }}>
              {f.newest ? ago(f.newest) : "never"}
            </div>
            <div className="label">{dormant ? "dormant, newest change" : "newest change inside"}</div>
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
