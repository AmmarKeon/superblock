import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Dialog } from "@astryxdesign/core/Dialog";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Basket, Loupe, Query, Settle } from "@lucasmarkes/hairline/react";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  api,
  inTauri,
  onDupes,
  DEFAULT_DUPE_MIN,
  DUPE_MIN_KEY,
  DUPE_MIN_SIZES,
  type DupeApply,
  type DupeEstimate,
  type DupeFolder,
  type DupeLinked,
  type DupeLoc,
  type DupeOverview,
  type DupePlan,
  type DupeProgress,
  type DupeRule,
  type DupeSet,
  type Summary,
} from "../lib/api";
import { ago, bytes, int, pct, plural } from "../lib/format";
import { CATS } from "../lib/palette";
import { usePref } from "../lib/prefs";
import { fileManager, trashName, useShown, useUi, type WidgetDef } from "../lib/ui";
import { HBars } from "../charts/HBars";
import { CatLegend } from "../components/ToggleLegend";
import { folderAttrs } from "../components/FolderMenu";
import { Art } from "../components/Art";
import { Fig } from "./Overview";

export const DUPLICATES_WIDGETS: WidgetDef[] = [
  { id: "figures", label: "Totals", group: "Numbers", simple: true },
  { id: "types", label: "Space you could free, by file type", group: "Charts" },
  { id: "drives", label: "Extra copies by drive", group: "Charts" },
  { id: "matrix", label: "What each pair of drives shares", group: "Tables" },
  { id: "folders", label: "Duplicate folders", group: "Lists", simple: true },
  { id: "sets", label: "Duplicate sets", group: "Lists", simple: true },
  { id: "linked", label: "Files that share space", group: "Lists" },
];

/** Widgets shown in Essentials mode. */

const SIZE_LABELS: Record<number, string> = { [64 << 10]: "64 KB", [1 << 20]: "1 MB", [10 << 20]: "10 MB", [100 << 20]: "100 MB" };
const driveName = (root: string) => root.replace(/[\\/]+$/, "") || root;

/** "about 12 minutes". Coarse on purpose: it is a guess. */
export function roughTime(seconds: number): string {
  if (seconds < 45) return "under a minute";
  const m = Math.round(seconds / 60);
  if (m < 60) return `about ${plural(m, "minute")}`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 || h >= 10 ? `about ${plural(h, "hour")}` : `about ${plural(h, "hour")} ${rest} min`;
}

// The search outlives the tab: switching tabs while it runs must not lose its progress.
let live: DupeProgress | null = null;
const watchers = new Set<(p: DupeProgress | null) => void>();
let listening = false;
const setLive = (p: DupeProgress | null) => {
  live = p;
  watchers.forEach((w) => w(p));
};
function listenOnce() {
  if (listening) return;
  listening = true;
  onDupes({ progress: (p) => setLive(p), done: () => setLive(null), failed: () => setLive(null) });
}

export function Duplicates({ summary, scanId, onMoved }: { summary: Summary; scanId: number; onMoved: (res: DupeApply) => void }) {
  const shown = useShown("duplicates");
  const { hiddenCats } = useUi();
  const [ov, setOv] = useState<DupeOverview | null | undefined>(undefined);
  const [minSize, setMinSize] = usePref<number>(DUPE_MIN_KEY, DEFAULT_DUPE_MIN);
  const [est, setEst] = useState<DupeEstimate | null>(null);
  const [asking, setAsking] = useState(false);
  const [run, setRun] = useState<DupeProgress | null>(live);
  const [error, setError] = useState<string | null>(null);
  const [keeping, setKeeping] = useState<number[] | null>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    listenOnce();
    watchers.add(setRun);
    // A search that finished while another tab was showing.
    const off = onDupes({
      progress: () => {},
      done: (o) => {
        setOv(o);
        setSel(new Set());
        setRefresh((n) => n + 1);
      },
      failed: (m) => setError(m),
    });
    return () => {
      watchers.delete(setRun);
      off();
    };
  }, []);

  useEffect(() => {
    let live = true;
    setSel(new Set());
    api
      .dupeOverview()
      .then((o) => live && setOv(o))
      .catch(() => live && setOv(null));
    return () => {
      live = false;
    };
  }, [scanId]);

  useEffect(() => {
    if (ov !== null && !asking) return;
    let alive = true;
    api
      .dupeEstimate(minSize)
      .then((e) => alive && setEst(e))
      .catch(() => alive && setEst(null));
    return () => {
      alive = false;
    };
  }, [ov, minSize, asking, scanId]);

  const start = async () => {
    setError(null);
    setAsking(false);
    setRun({ phase: 0, bytes_done: 0, bytes_total: 0, files_done: 0, files_total: 0, sets: 0, current: "", elapsed_ms: 0 });
    try {
      await api.dupeFind(minSize);
    } catch (e) {
      setRun(null);
      setError(String(e));
    }
  };

  const moved = (res: DupeApply) => {
    setOv(res.overview);
    setSel(new Set());
    setRefresh((n) => n + 1);
    onMoved(res);
  };

  if (ov === undefined) return <div className="grid"><section className="panel span-12"><div className="skel" style={{ height: 120 }} /></section></div>;

  const minPicker = (
    <MinSize value={minSize} onChange={setMinSize} indexMin={est?.index_min} />
  );

  return (
    <div className="grid">
      {error && (
        <section className="panel span-12">
          <div className="error-line">{error}</div>
        </section>
      )}

      {run && <RunPanel p={run} />}

      {!run && ov === null && (
        <section className="panel span-12">
          <div className="dupe-intro">
            <Art figure={Loupe} width={130} label="A magnifying glass" plate="var(--surface)" />
            <div className="dupe-intro-body">
              <h2>Find duplicate files</h2>
              <p className="panel-sub">
                Files that are exactly the same, wherever they are in this scan. For each set you will see where every copy is and how much space you would get back by keeping one.
              </p>
              <p className="panel-sub">
                Superblock does not read file contents when it scans. This step does: it reads the files that might be duplicates, only to compare them. Nothing leaves your computer.
              </p>
              <div className="dupe-controls">{minPicker}</div>
              <p className="dupe-estimate num">
                {est ? (
                  est.files > 0 ? (
                    <>
                      About <b>{plural(est.files, "file")}</b>, <b>{bytes(est.bytes)}</b> to compare, {roughTime(est.seconds)} at most.
                    </>
                  ) : (
                    <>No two files of {SIZE_LABELS[minSize] ?? bytes(minSize)} or more are the same size, so there is nothing to compare.</>
                  )
                ) : (
                  <span className="faint">Working out how much would be read…</span>
                )}
                {est && est.cloud_skipped > 0 && <span className="faint"> {plural(est.cloud_skipped, "cloud-only file")} will be left alone.</span>}
              </p>
              <Button label="Find duplicates…" variant="primary" onClick={() => setAsking(true)} isDisabled={!est || est.files === 0} />
            </div>
          </div>
        </section>
      )}

      {!run && ov && (
        <Results
          ov={ov}
          summaryTotal={summary.total}
          shown={shown}
          hiddenCats={hiddenCats}
          refresh={refresh}
          sel={sel}
          setSel={setSel}
          onAgain={() => setAsking(true)}
          onKeep={(ids) => setKeeping(ids)}
        />
      )}

      {asking && (
        <Dialog isOpen onOpenChange={(o) => !o && setAsking(false)} width={500} purpose="required" aria-label="Find duplicates">
          <div className="scan-dialog">
            <Art figure={Loupe} width={120} label="A magnifying glass" plate="var(--raised)" />
            <h2 className="dialog-title">Read files to find duplicates?</h2>
            <p className="panel-sub">This reads the contents of files that might be duplicates, to compare them. Nothing leaves your computer. Files are opened read-only and never changed.</p>
            <div className="dupe-controls">{minPicker}</div>
            <div className="mini-figs" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
              <div>
                <div className="value">{est ? int(est.files) : "–"}</div>
                <div className="label">files to compare</div>
              </div>
              <div>
                <div className="value">{est ? bytes(est.bytes) : "–"}</div>
                <div className="label">to read, at most</div>
              </div>
              <div>
                <div className="value">{est ? roughTime(est.seconds).replace("about ", "") : "–"}</div>
                <div className="label">at most</div>
              </div>
            </div>
            <p className="panel-sub">Most files are ruled out by their size, then by their first and last 64 KB, so it usually reads far less. You can cancel at any time and keep what was found.</p>
            <div className="dialog-actions">
              <Button label="Cancel" variant="secondary" onClick={() => setAsking(false)} />
              <Button label="Find duplicates" variant="primary" onClick={start} isDisabled={!est || est.files === 0} />
            </div>
          </div>
        </Dialog>
      )}

      {keeping && ov && (
        <KeepDialog
          sets={keeping}
          overview={ov}
          onClose={() => setKeeping(null)}
          onDone={(res) => {
            moved(res);
          }}
        />
      )}
    </div>
  );
}

function MinSize({ value, onChange, indexMin }: { value: number; onChange: (n: number) => void; indexMin?: number }) {
  const tooSmall = (n: number) => indexMin != null && n < indexMin;
  return (
    <div>
      <span className="control-label">Compare files of at least</span>
      <SegmentedControl label="Smallest file to compare" size="sm" value={String(value)} onChange={(v) => onChange(Number(v))}>
        {DUPE_MIN_SIZES.map((n) => (
          <SegmentedControlItem key={n} value={String(n)} label={SIZE_LABELS[n]} isDisabled={tooSmall(n)} />
        ))}
      </SegmentedControl>
      {indexMin != null && DUPE_MIN_SIZES.some(tooSmall) && (
        <p className="faint dupe-hint">This scan only remembered files of {SIZE_LABELS[indexMin] ?? bytes(indexMin)} or more. To compare smaller ones, choose a smaller size in Settings and scan again.</p>
      )}
    </div>
  );
}

function RunPanel({ p }: { p: DupeProgress }) {
  const speed = p.elapsed_ms > 0 ? p.bytes_done / (p.elapsed_ms / 1000) : 0;
  const filesPerSec = p.elapsed_ms > 0 ? p.files_done / (p.elapsed_ms / 1000) : 0;
  const left = p.bytes_total - p.bytes_done;
  // An honest estimate needs the speed to settle first.
  const remaining = p.elapsed_ms > 5000 && speed > 0 && left > 0 ? left / speed : null;
  const phase = ["Getting ready", "Comparing the first and last 64 KB", "Reading whole files", "Finishing up"][p.phase] ?? "Working";
  return (
    <section className="panel span-12" aria-live="polite">
      <div className="panel-head">
        <div>
          <h2>Finding duplicates</h2>
          <p className="panel-sub">{phase}. Files are read, never changed.</p>
        </div>
        <Button label="Cancel" variant="secondary" size="sm" onClick={() => api.dupeCancel()} />
      </div>
      <ProgressBar label="Bytes read" isLabelHidden value={p.bytes_total > 0 ? Math.min(100, (p.bytes_done / p.bytes_total) * 100) : 0} isIndeterminate={p.bytes_total === 0} />
      <div className="figures" style={{ marginTop: 16 }}>
        <Fig label="Read so far" value={bytes(p.bytes_done)} sub={p.bytes_total ? `of ${bytes(p.bytes_total)} to read` : undefined} />
        <Fig label="Sets found so far" value={int(p.sets)} />
        <Fig label="Speed" value={`${bytes(speed)}/s`} sub={`${int(filesPerSec)} files a second`} />
        <Fig label="Time left" value={remaining == null ? "Working it out" : roughTime(remaining).replace("about ", "")} sub={remaining == null ? undefined : "at the current speed"} />
      </div>
      {p.current && (
        <div className="faint path-line" style={{ marginTop: 12 }} title={p.current}>
          <bdi dir="auto">{p.current}</bdi>
        </div>
      )}
    </section>
  );
}

type Filters = { search: string; cat: number | null; drive: number | null; min: number };

function Results({
  ov,
  summaryTotal,
  shown,
  hiddenCats,
  refresh,
  sel,
  setSel,
  onAgain,
  onKeep,
}: {
  ov: DupeOverview;
  summaryTotal: number;
  shown: (id: string) => boolean;
  hiddenCats: number[];
  refresh: number;
  sel: Set<number>;
  setSel: (s: Set<number>) => void;
  onAgain: () => void;
  onKeep: (ids: number[]) => void;
}) {
  const t = ov.totals;
  const [f, setF] = useState<Filters>({ search: "", cat: null, drive: null, min: 0 });
  const [sets, setSets] = useState<{ rows: DupeSet[]; matched: number; matched_reclaimable: number } | null>(null);
  const [folders, setFolders] = useState<DupeFolder[]>([]);
  const [linked, setLinked] = useState<DupeLinked[]>([]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; loc: DupeLoc } | null>(null);
  const debounced = useDebounced(f.search, 200);
  // Set numbers are reassigned after copies move, so an open row would point at a different set.
  useEffect(() => setOpen(new Set()), [refresh]);

  useEffect(() => {
    let alive = true;
    api
      .dupeSets({ search: debounced || undefined, cat: f.cat ?? undefined, drive: f.drive ?? undefined, min_size: f.min || undefined, limit: 200 })
      .then((r) => alive && setSets(r))
      .catch(() => alive && setSets({ rows: [], matched: 0, matched_reclaimable: 0 }));
    return () => {
      alive = false;
    };
  }, [debounced, f.cat, f.drive, f.min, refresh, ov]);

  useEffect(() => {
    let alive = true;
    api.dupeFolders(12).then((r) => alive && setFolders(r)).catch(() => {});
    api.dupeLinked(10).then((r) => alive && setLinked(r)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [refresh, ov]);

  const catRows = ov.by_cat.filter((c) => c.files > 0);
  const multi = ov.roots.length > 1;
  const heat = Math.max(1, ...ov.matrix.flat());
  const anyFilter = f.search !== "" || f.cat != null || f.drive != null || f.min > 0;
  const rows = sets?.rows ?? [];
  const allShownSelected = rows.length > 0 && rows.every((r) => sel.has(r.id));

  const toggle = (id: number) => {
    const n = new Set(sel);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setSel(n);
  };

  if (t.sets === 0 && !ov.partial) {
    return (
      <section className="panel span-12">
        <div className="state-box">
          <Art figure={Settle} width={110} label="Settled layers" plate="var(--surface)" />
          <b>No duplicates found</b>
          <span className="muted">No two files of {SIZE_LABELS[ov.min_size] ?? bytes(ov.min_size)} or more have the same contents.</span>
          <Button label="Search again" variant="secondary" size="sm" onClick={onAgain} />
        </div>
      </section>
    );
  }

  return (
    <>
      {ov.partial && (
        <section className="panel span-12">
          <div className="filter-pill" style={{ margin: 0 }}>
            <span>
              <b>Partial result.</b> The search was cancelled. Every set below was confirmed byte for byte, but there may be more.
            </span>
            <Button label="Find the rest" variant="secondary" size="sm" onClick={onAgain} />
          </div>
        </section>
      )}

      {shown("figures") && (
        <section className="panel span-12">
          <p className="lede">
            <b>{bytes(t.bytes)}</b> is in <b>{plural(t.files, "duplicate file")}</b>. Keeping one copy of each frees <b>{bytes(t.reclaimable)}</b>
            {summaryTotal > 0 && <> ({pct(t.reclaimable, summaryTotal)} of what was scanned)</>}.
          </p>
          <div className="figures">
            <Fig label="Space you could free" value={bytes(t.reclaimable)} count={t.reclaimable} sub="by keeping one copy of each" />
            <Fig label="Duplicate files" value={int(t.files)} sub={plural(t.sets, "set")} />
            <Fig label="Duplicate folders" value={int(t.folders)} sub={t.folders ? `${bytes(t.folder_reclaimable)} to free` : "none found"} />
            <Fig label="Share space already" value={int(t.linked)} sub="linked, use no extra space" title="Hard links and clones: several names for one copy on the drive. They are not counted as duplicates." />
          </div>
          <p className="panel-sub" style={{ marginTop: 14 }}>
            Compared files of {SIZE_LABELS[ov.min_size] ?? bytes(ov.min_size)} or more; {bytes(ov.bytes_read)} read.
            {ov.unreadable > 0 && <> {plural(ov.unreadable, "file")} could not be read.</>}
            {ov.cloud_skipped > 0 && <> {plural(ov.cloud_skipped, "cloud-only file")} left alone, never downloaded.</>}{" "}
            <button className="link-btn" onClick={onAgain}>Search again</button>
          </p>
        </section>
      )}

      {shown("types") && (
        <section className={`panel ${multi && shown("drives") ? "span-6" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>Space you could free, by file type</h2>
              <p className="panel-sub">What keeping one copy of each set would free, by kind of file.</p>
            </div>
          </div>
          <CatLegend present={(i) => (ov.by_cat[i]?.files ?? 0) > 0} />
          <HBars
            items={catRows
              .filter((c) => !hiddenCats.includes(c.cat))
              .map((c) => ({
                key: CATS[c.cat].name,
                label: CATS[c.cat].name,
                value: c.reclaimable,
                color: CATS[c.cat].color,
                display: bytes(c.reclaimable),
                tip: { title: CATS[c.cat].name, rows: [["Space you could free", bytes(c.reclaimable)], ["Duplicate files", int(c.files)]] },
              }))}
          />
        </section>
      )}

      {shown("drives") && multi && (
        <section className={`panel ${shown("types") ? "span-6" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>Extra copies by drive</h2>
              <p className="panel-sub">Which drives hold the copies beyond the first one.</p>
            </div>
          </div>
          <HBars
            items={ov.drives
              .filter((d) => d.extra > 0)
              .map((d) => ({
                key: d.root,
                label: driveName(d.root),
                value: d.extra,
                color: "var(--accent)",
                swatch: false,
                display: bytes(d.extra),
                tip: { title: d.root, rows: [["Extra copies here", int(d.files)], ["Space they use", bytes(d.extra)]] },
              }))}
          />
        </section>
      )}

      {shown("matrix") && multi && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>What each pair of drives shares</h2>
              <p className="panel-sub">Bytes held on both drives. A big number between two drives usually means one is a copy of the other. The diagonal is space freed by extra copies inside one drive.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="matrix">
              <thead>
                <tr>
                  <th />
                  {ov.roots.map((r) => (
                    <th key={r}>{driveName(r)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ov.roots.map((r, i) => (
                  <tr key={r}>
                    <th>{driveName(r)}</th>
                    {ov.roots.map((c, j) => (
                      <td
                        key={c}
                        className="num"
                        style={{ ["--heat" as string]: ov.matrix[i][j] / heat }}
                        title={i === j ? `Extra copies inside ${driveName(r)}` : `${driveName(r)} and ${driveName(c)} both hold ${bytes(ov.matrix[i][j])}`}
                      >
                        {ov.matrix[i][j] > 0 ? bytes(ov.matrix[i][j]) : <span className="faint">–</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {shown("folders") && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>Duplicate folders</h2>
              <p className="panel-sub">Whole folders whose every file is also in another folder, with the same names. Usually the quickest wins. Right-click a folder to open it or move it to the {trashName}.</p>
            </div>
          </div>
          {folders.length === 0 ? (
            <p className="muted">No folder is an exact copy of another one.</p>
          ) : (
            <ul className="dupe-folders">
              {folders.map((g) => (
                <li key={g.id}>
                  <div className="dupe-folder-head">
                    <b title={g.name}>
                      <bdi dir="auto">{g.name}</bdi>
                    </b>
                    <span className="num faint">
                      {plural(g.copies.length, "copy", "copies")} · {bytes(g.size)} each · {plural(g.files, "file")}
                    </span>
                    <span className="num dupe-free">frees {bytes(g.reclaimable)}</span>
                  </div>
                  {g.copies.map((c) => (
                    <div key={c.node} className="dupe-path path-line" {...folderAttrs({ path: c.path, name: g.name, id: c.node }, bytes(g.size))} title={c.path}>
                      <bdi dir="auto">{c.path}</bdi>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {shown("sets") && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>Duplicate sets</h2>
              <p className="panel-sub">Each set is a file that exists more than once, biggest saving first. Open a set to see every copy.</p>
            </div>
          </div>
          <div className="control-row">
            <div className="search-box">
              <span className="control-label">Search</span>
              <TextInput label="Search file names" isLabelHidden size="sm" value={f.search} onChange={(v) => setF({ ...f, search: v })} placeholder="File name" autoComplete="off" hasSpellCheck={false} />
            </div>
            <div>
              <label className="control-label" htmlFor="dupe-type">Type</label>
              <select id="dupe-type" className="native-select" value={f.cat ?? ""} onChange={(e) => setF({ ...f, cat: e.target.value === "" ? null : Number(e.target.value) })}>
                <option value="">All types</option>
                {catRows.map((c) => (
                  <option key={c.cat} value={c.cat}>{CATS[c.cat].name}</option>
                ))}
              </select>
            </div>
            {multi && (
              <div>
                <label className="control-label" htmlFor="dupe-drive">Drive</label>
                <select id="dupe-drive" className="native-select" value={f.drive ?? ""} onChange={(e) => setF({ ...f, drive: e.target.value === "" ? null : Number(e.target.value) })}>
                  <option value="">All drives</option>
                  {ov.roots.map((r, i) => (
                    <option key={r} value={i}>{driveName(r)}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="control-label" htmlFor="dupe-min">Each copy at least</label>
              <select id="dupe-min" className="native-select" value={f.min} onChange={(e) => setF({ ...f, min: Number(e.target.value) })}>
                <option value={0}>Any size</option>
                {[1 << 20, 10 << 20, 100 << 20, 1 << 30].filter((n) => n >= ov.min_size).map((n) => (
                  <option key={n} value={n}>{bytes(n)}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="dupe-bar">
            <label className="dupe-check">
              <input
                type="checkbox"
                checked={allShownSelected}
                onChange={() => setSel(allShownSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                disabled={rows.length === 0}
              />
              <span>Select all shown</span>
            </label>
            <span className="muted num">
              {sets ? (
                <>
                  {plural(sets.matched, "set")}
                  {anyFilter && " match"}, {bytes(sets.matched_reclaimable)} to free
                  {sets.matched > rows.length && <> · showing the biggest {int(rows.length)}</>}
                </>
              ) : (
                "Loading…"
              )}
            </span>
            <span style={{ flex: 1 }} />
            <Button
              label={`Keep one, move the rest to the ${trashName}…`}
              variant="secondary"
              size="sm"
              isDisabled={sel.size === 0}
              onClick={() => onKeep([...sel])}
            />
          </div>

          {sets && rows.length === 0 && (
            <div className="state-box">
              <Art figure={Query} width={100} label="A question mark" plate="var(--surface)" />
              <span className="muted">Nothing matches these filters.</span>
            </div>
          )}
          <ul className="dupe-sets">
            {rows.map((s) => {
              const isOpen = open.has(s.id);
              return (
                <li key={s.id} className={isOpen ? "open" : ""}>
                  <div className="dupe-set-head">
                    <input type="checkbox" aria-label={`Select ${s.name}`} checked={sel.has(s.id)} onChange={() => toggle(s.id)} />
                    <button
                      className="dupe-set-toggle"
                      aria-expanded={isOpen}
                      onClick={() => {
                        const n = new Set(open);
                        if (n.has(s.id)) n.delete(s.id);
                        else n.add(s.id);
                        setOpen(n);
                      }}
                    >
                      <i className="swatch" style={{ background: CATS[s.cat]?.color }} aria-hidden="true" />
                      <span className="dupe-name" title={s.name}>
                        <bdi dir="auto">{s.name}</bdi>
                      </span>
                      <span className="num faint dupe-meta">
                        {bytes(s.size)} × {s.copies}
                      </span>
                      <span className="num dupe-free">frees {bytes(s.reclaimable)}</span>
                    </button>
                  </div>
                  {isOpen && (
                    <div className="dupe-locs">
                      {s.locs.map((l) => (
                        <div key={l.path} className="dupe-loc" onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, loc: l }); }}>
                          <span className="dupe-drive">{driveName(ov.roots[l.root] ?? "")}</span>
                          <span className="dupe-folder path-line" {...folderAttrs({ path: l.folder, name: l.folder.split(/[\\/]/).pop(), id: l.node })} onContextMenu={(e) => e.stopPropagation()} title={l.folder}>
                            <bdi dir="auto">{l.folder}</bdi>
                          </span>
                          <span className="faint num dupe-when">{ago(l.mtime)}</span>
                          {l.also > 0 && (
                            <span className="faint dupe-shares" title="Other names for this same file. They use no extra space.">
                              + {plural(l.also, l.also_kind === "clone" ? "clone" : "other name")} sharing space
                            </span>
                          )}
                        </div>
                      ))}
                      <div>
                        <Button label="Keep one…" variant="secondary" size="sm" onClick={() => onKeep([s.id])} />
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {shown("linked") && linked.length > 0 && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>Files that share space</h2>
              <p className="panel-sub">Several names for one copy on the drive (links and clones). Removing one name frees nothing, so these are not counted as duplicates.</p>
            </div>
          </div>
          <ul className="dupe-sets">
            {linked.map((l, i) => (
              <li key={i}>
                <div className="dupe-set-head">
                  <span className="dupe-name" title={l.name}>
                    <bdi dir="auto">{l.name}</bdi>
                  </span>
                  <span className="num faint dupe-meta">{bytes(l.size)} used once</span>
                </div>
                <div className="dupe-locs">
                  {l.locs.map((x) => (
                    <div key={x.path} className="dupe-loc">
                      <span className="dupe-drive">{driveName(ov.roots[x.root] ?? "")}</span>
                      <span className="dupe-folder path-line" title={x.path}>
                        <bdi dir="auto">{x.path}</bdi>
                      </span>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {menu && <CopyMenu at={{ x: menu.x, y: menu.y }} loc={menu.loc} onClose={() => setMenu(null)} />}
    </>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Right-click on one copy: open it, find it, copy its path. */
function CopyMenu({ at, loc, onClose }: { at: { x: number; y: number }; loc: DupeLoc; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - el.offsetWidth - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - el.offsetHeight - 8)) });
    el.querySelector<HTMLButtonElement>("button")?.focus();
  }, [at]);
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e.type === "pointerdown" && ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [onClose]);
  const items: { label: string; run: () => void; hidden?: boolean }[] = [
    { label: "Open file", run: () => openPath(loc.path), hidden: !inTauri },
    { label: `Show in ${fileManager}`, run: () => revealItemInDir(loc.path), hidden: !inTauri },
    { label: "Copy path", run: () => void navigator.clipboard?.writeText(loc.path).catch(() => {}) },
  ];
  return (
    <div ref={ref} className="ctx-menu" role="menu" aria-label={loc.name} style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      <div className="ctx-head">
        <span className="ctx-name" title={loc.name}>
          <bdi dir="auto">{loc.name}</bdi>
        </span>
        <span className="num faint">{bytes(loc.size)}</span>
      </div>
      {items
        .filter((i) => !i.hidden)
        .map((i) => (
          <button
            key={i.label}
            role="menuitem"
            className="ctx-item"
            onClick={() => {
              onClose();
              i.run();
            }}
          >
            {i.label}
          </button>
        ))}
    </div>
  );
}

type RuleKind = "newest" | "oldest" | "shortest" | "drive" | "manual";

/** Choose which copy of each set to keep, see every file that would move, then move them. */
function KeepDialog({ sets, overview, onClose, onDone }: { sets: number[]; overview: DupeOverview; onClose: () => void; onDone: (res: DupeApply) => void }) {
  const [kind, setKind] = useState<RuleKind>("newest");
  const [drive, setDrive] = useState(0);
  const [manual, setManual] = useState<Record<number, number>>({});
  const [plan, setPlan] = useState<DupePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DupeApply | null>(null);

  const rule: DupeRule = useMemo(
    () => (kind === "drive" ? { kind, root: drive } : kind === "manual" ? { kind, keep: manual } : { kind }),
    [kind, drive, manual],
  );
  useEffect(() => {
    let alive = true;
    api
      .dupePlan(sets, rule)
      .then((p) => alive && setPlan(p))
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [sets, rule]);

  const choose = (k: RuleKind) => {
    if (k === "manual" && plan) setManual(Object.fromEntries(plan.rows.map((r) => [r.item.set, r.item.keep])));
    setKind(k);
  };

  const confirm = async () => {
    if (!plan || plan.rows.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.dupeApply(plan.rows.map((r) => r.item));
      if (res.report.skipped.length === 0) {
        onDone(res);
        onClose();
      } else {
        setResult(res);
        onDone(res);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={560} purpose="required" aria-label="Moved">
        <div className="scan-dialog">
          <h2 className="dialog-title">
            Moved {plural(result.report.moved_files, "file")} to the {trashName}
          </h2>
          <p className="panel-sub">
            {bytes(result.report.moved_bytes)} will come back when you empty the {trashName}. {plural(result.report.skipped.length, "file")} {result.report.skipped.length === 1 ? "was" : "were"} left alone:
          </p>
          <ul className="dupe-skipped">
            {result.report.skipped.map((s) => (
              <li key={s.path}>
                <span className="path-line" title={s.path}>
                  <bdi dir="auto">{s.path}</bdi>
                </span>
                <span className="faint">{s.reason}</span>
              </li>
            ))}
          </ul>
          <div className="dialog-actions">
            <Button label="Done" variant="primary" onClick={onClose} />
          </div>
        </div>
      </Dialog>
    );
  }

  const driveChoices = overview.roots.map((r, i) => ({ r, i }));
  return (
    <Dialog isOpen onOpenChange={(o) => !o && !busy && onClose()} width={680} purpose="required" aria-label={`Keep one, move the rest to the ${trashName}`}>
      <div className="scan-dialog keep-dialog">
        <h2 className="dialog-title">Keep one, move the rest to the {trashName}</h2>
        <div>
          <span className="control-label">Keep the</span>
          <SegmentedControl label="Which copy to keep" size="sm" value={kind} onChange={(v) => choose(v as RuleKind)}>
            <SegmentedControlItem value="newest" label="Newest" />
            <SegmentedControlItem value="oldest" label="Oldest" />
            <SegmentedControlItem value="shortest" label="Shortest path" />
            {overview.roots.length > 1 && <SegmentedControlItem value="drive" label="One on a drive" />}
            <SegmentedControlItem value="manual" label="Choose by hand" />
          </SegmentedControl>
          {kind === "drive" && (
            <div style={{ marginTop: 8 }}>
              <label className="control-label" htmlFor="keep-drive">Keep the copy on</label>
              <select id="keep-drive" className="native-select" value={drive} onChange={(e) => setDrive(Number(e.target.value))}>
                {driveChoices.map(({ r, i }) => (
                  <option key={r} value={i}>{driveName(r)}</option>
                ))}
              </select>
              {plan && plan.undecided > 0 && <span className="faint"> {plural(plan.undecided, "set")} {plan.undecided === 1 ? "has" : "have"} no copy there and will be left alone.</span>}
            </div>
          )}
        </div>

        {plan && (
          <div className="mini-figs" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div>
              <div className="value">{int(plan.files)}</div>
              <div className="label">files move to the {trashName}</div>
            </div>
            <div>
              <div className="value">{bytes(plan.bytes)}</div>
              <div className="label">you get back when it is emptied</div>
            </div>
          </div>
        )}

        <div className="keep-list" tabIndex={0} aria-label="Files that will move">
          {!plan && <div className="skel" style={{ height: 60 }} />}
          {plan?.rows.map((r) => {
            const copies = [{ i: r.item.keep, l: r.keep }, ...r.item.moves.map((i, k) => ({ i, l: r.moves[k] }))].sort((a, b) => a.i - b.i);
            return (
              <div key={r.item.set} className="keep-set">
                <div className="keep-name">
                  <b title={r.name}>
                    <bdi dir="auto">{r.name}</bdi>
                  </b>
                  <span className="num faint">{bytes(r.size)} each</span>
                </div>
                {copies.map(({ i, l }) => {
                  const keeps = i === r.item.keep;
                  return (
                    <label key={i} className={`keep-row${keeps ? " keeps" : ""}`}>
                      {kind === "manual" ? (
                        <input type="radio" name={`keep-${r.item.set}`} checked={keeps} onChange={() => setManual({ ...manual, [r.item.set]: i })} />
                      ) : (
                        <span className="keep-tag">{keeps ? "Keep" : "Move"}</span>
                      )}
                      <span className="path-line" title={l.path}>
                        <bdi dir="auto">{l.path}</bdi>
                      </span>
                      <span className="faint num">
                        {l.also > 0 && !keeps && <>+ {plural(l.also, "other name")} move too · </>}
                        {ago(l.mtime)}
                      </span>
                    </label>
                  );
                })}
              </div>
            );
          })}
          {plan && plan.rows.length === 0 && (
            <div className="state-box">
              <Art figure={Basket} width={90} label="An empty basket" plate="var(--raised)" />
              <span className="muted">Nothing to move with this choice.</span>
            </div>
          )}
        </div>

        <p className="panel-sub">
          At least one copy of every file always stays. Nothing is deleted for good: the files go to the {trashName}. Each file's size and modified time are checked first, and any that changed are left alone.
        </p>
        {error && <div className="error-line">{error}</div>}
        <div className="dialog-actions">
          <Button label="Cancel" variant="secondary" onClick={onClose} isDisabled={busy} />
          <Button
            label={plan ? `Move ${plural(plan.files, "file")} to the ${trashName}` : `Move to the ${trashName}`}
            variant="destructive"
            onClick={confirm}
            isLoading={busy}
            isDisabled={!plan || plan.rows.length === 0}
          />
        </div>
      </div>
    </Dialog>
  );
}
