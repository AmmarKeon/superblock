import { useEffect, useState } from "react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { api, type FolderRow, type Summary } from "../lib/api";
import { bytes, compact, int, pct, pctOf, plural } from "../lib/format";
import { CATS } from "../lib/palette";
import { useShown, useUi, type WidgetDef } from "../lib/ui";
import { SegBar, type Seg } from "../charts/SegBar";
import { HBars, SkelBars } from "../charts/HBars";
import { Pareto, Timeline } from "../charts/svg";
import { CatLegend } from "../components/ToggleLegend";
import { folderAttrs } from "../components/FolderMenu";
import { PanelHead, PanelNote } from "../components/Help";
import { byteFrames, Count } from "../lib/motion";
import type { FolderIntent } from "./Folders";

export const OVERVIEW_WIDGETS: WidgetDef[] = [
  { id: "composition", label: "Composition", group: "Charts", simple: true },
  { id: "timeline", label: "Last modified by month", group: "Charts" },
  { id: "pareto", label: "Concentration", group: "Charts" },
  { id: "depth", label: "Size by folder depth", group: "Charts" },
  { id: "hotspots", label: "Biggest hotspots", group: "Lists", simple: true },
  { id: "n-scanned", label: "Scanned", group: "Numbers", simple: true },
  { id: "n-files", label: "Files", group: "Numbers", simple: true },
  { id: "n-folders", label: "Folders", group: "Numbers", simple: true },
  { id: "n-old", label: "Old files", group: "Numbers", simple: true },
  { id: "n-dormant", label: "Not changed in a year", group: "Numbers", simple: true },
  { id: "n-hotspots", label: "Hotspots", group: "Numbers" },
  { id: "n-exts", label: "File extensions", group: "Numbers" },
  { id: "n-empty", label: "Empty folders", group: "Numbers" },
  { id: "n-cloud", label: "Cloud-only files", group: "Numbers", simple: true },
  { id: "n-hidden", label: "Not visible to the scan", group: "Numbers", simple: true },
  { id: "n-double", label: "Counted more than once", group: "Numbers", simple: true },
  { id: "n-skipped", label: "Skipped folders", group: "Numbers", simple: true },
];

/** Which age range a month of the Last modified chart falls in: 0 is the current month. */
const ageOfMonth = (monthsAgo: number) => (monthsAgo < 1 ? 1 : monthsAgo < 6 ? 2 : monthsAgo < 12 ? 3 : monthsAgo < 36 ? 4 : 5);

/**
 * A big number. With `count`, the number counts up to `value` the first time it
 * is shown: `count` is the raw number that `value` was formatted from.
 */
export function Fig({ label, value, sub, title, count }: { label: string; value: string; sub?: string; title?: string; count?: number }) {
  const m = /^(\S+) (B|KB|MB|GB|TB|PB|EB|ZB)$/.exec(value);
  const [v, u] = m ? [m[1], m[2]] : [value, ""];
  const frame = u ? byteFrames(u) : v === int(count ?? NaN) ? int : compact;
  return (
    <div className="figure" title={title}>
      <div className="label">{label}</div>
      <div className="value">
        {count != null && Number.isFinite(count) ? <Count n={count} final={v} frame={frame} id={`fig:${label}`} /> : v}
        {u && <span className="unit">{u}</span>}
      </div>
      {sub && <div className="sub num">{sub}</div>}
    </div>
  );
}

export function Overview({ summary: s, onGo, onFolders }: { summary: Summary; onGo: (tab: string) => void; onFolders: (i: FolderIntent) => void }) {
  const shown = useShown("overview");
  const { hiddenCats } = useUi();
  const [span, setSpan] = useState("120");
  const [hot, setHot] = useState<FolderRow[] | null>(null);
  useEffect(() => {
    api
      .top({ mode: "hotspot", sort: "size", limit: 8 })
      .then((r) => setHot(r.rows))
      .catch(() => setHot([]));
  }, [s]);

  const old = s.ages[4] + s.ages[5];
  const used = s.disk_total != null && s.disk_free != null ? s.disk_total - s.disk_free : null;
  const hidden = used != null ? Math.max(0, used - s.total) : 0;
  const double = used != null ? Math.max(0, s.total - used) : 0;
  const visibleBytes = s.cats.reduce((a, b, i) => (hiddenCats.includes(i) ? a : a + b), 0);
  const visibleFiles = s.cat_files.reduce((a, b, i) => (hiddenCats.includes(i) ? a : a + b), 0);

  const segs: Seg[] = CATS.map((c, i) => ({
    value: hiddenCats.includes(i) ? 0 : s.cats[i],
    color: c.color,
    tip: { title: c.name, rows: [["Size", bytes(s.cats[i])], ["Files", int(s.cat_files[i])], ["Of shown", pct(s.cats[i], visibleBytes)]] },
    pick: s.cats[i] > 0 ? { label: `Show ${c.name} in Folders`, run: () => onFolders({ kind: "filter", cat: i }) } : undefined,
  }));
  if (hidden > 0) {
    segs.push({ value: hidden, color: "var(--space-hidden)", tip: { title: "Not visible to the scan", rows: [["Size", bytes(hidden)]] } });
  }
  if (s.disk_free) {
    segs.push({ value: s.disk_free, color: "var(--space-free)", tip: { title: "Free", rows: [["Size", bytes(s.disk_free)]] } });
  }

  const figs: [string, React.ReactNode][] = [
    ["n-scanned", <Fig label="Scanned" value={bytes(s.total)} count={s.total} sub={s.disk_total ? `${pct(s.total, s.disk_total)} of capacity` : undefined} />],
    ["n-files", <Fig label="Files" value={compact(s.files)} count={s.files} sub={s.files ? `${bytes(s.total / s.files)} average` : "no files"} />],
    ["n-folders", <Fig label="Folders" value={compact(s.dirs)} count={s.dirs} sub={s.dirs ? `${compact(s.files / s.dirs)} files each` : undefined} />],
    [
      "n-old",
      <Fig
        label="Old files"
        value={bytes(old)} count={old}
        sub={`${pct(old, s.total)}, not changed in a year`}
        title="Files last changed over a year ago. Their folders may still hold newer files."
      />,
    ],
    [
      "n-dormant",
      <Fig
        label="Not changed in a year"
        value={bytes(s.dormant_bytes)} count={s.dormant_bytes}
        sub={`${plural(s.dormant_folders, "folder")}, nothing inside changed`}
        title="Folders where no file anywhere inside was changed in the last year."
      />,
    ],
    ["n-hotspots", <Fig label="Hotspots" value={int(s.hotspots)} count={s.hotspots} sub="where the space really sits" title="Folders where no single subfolder holds half the size: the places where bytes actually live." />],
    ["n-exts", <Fig label="File extensions" value={int(s.ext_count)} count={s.ext_count} sub="distinct types" />],
    ["n-empty", <Fig label="Empty folders" value={compact(s.empty_folders)} count={s.empty_folders} />],
    ["n-cloud", <Fig label="Cloud-only files" value={bytes(s.cloud_bytes)} count={s.cloud_bytes} sub={plural(s.cloud_files, "placeholder")} />],
    ...(hidden > 0 ? ([["n-hidden", <Fig label="Not visible to the scan" value={bytes(hidden)} count={hidden} sub={plural(s.denied, "folder") + " not readable"} />]] as [string, React.ReactNode][]) : []),
    ...(double > 0
      ? ([["n-double", <Fig label="Counted more than once" value={bytes(double)} count={double} sub="hard-linked files" title="Hard-linked files (common in Windows system folders) show up once per link, so they add up to more than the drive holds." />]] as [string, React.ReactNode][])
      : []),
    ...(s.excluded.length ? ([["n-skipped", <Fig label="Skipped folders" value={int(s.excluded.length)} count={s.excluded.length} sub="left out of scan" />]] as [string, React.ReactNode][]) : []),
  ];
  const visibleFigs = figs.filter(([id]) => shown(id));
  const maxDepth = s.depth.reduce((best, d, i, arr) => (d.bytes > arr[best].bytes ? i : best), 0);

  return (
    <div className="grid">
      {shown("composition") && (
        <section className="panel span-12">
          <PanelHead title="Composition" help="What kinds of files use space. Click a type to see its folders. Switch a type off in the legend to see the rest without it.">
            <div className="head-figs num">
              {hiddenCats.length > 0 && (
                <>
                  <span>
                    <b>{bytes(visibleBytes)}</b> shown
                  </span>
                  <span>
                    <b>{pct(visibleBytes, s.total)}</b> of scanned
                  </span>
                  <span>
                    <b>{compact(visibleFiles)}</b> files
                  </span>
                </>
              )}
              <span>
                <button className="link-btn" style={{ fontSize: 13 }} onClick={() => onGo("types")}>
                  Full breakdown
                </button>
              </span>
            </div>
          </PanelHead>
          <SegBar segs={segs} height={28} reveal="composition" />
          <CatLegend
            present={(i) => s.cats[i] > 0}
            extra={
              <>
                {hidden > 0 && (
                  <span>
                    <i className="swatch" style={{ background: "var(--space-hidden)" }} />
                    Not visible to the scan
                  </span>
                )}
                {s.disk_free != null && (
                  <span>
                    <i className="swatch" style={{ background: "var(--space-free)" }} />
                    Free
                  </span>
                )}
              </>
            }
          />
        </section>
      )}

      {visibleFigs.length > 0 && (
        <section className="panel span-12">
          <div className="figures">
            {visibleFigs.map(([id, node]) => (
              <div key={id}>{node}</div>
            ))}
          </div>
          <PanelNote about="these numbers">
            Old files were last changed over a year ago, even inside busy folders. Folders not changed in a year had nothing inside changed at all: the safest ones to archive.{" "}
            <button className="link-btn" style={{ fontSize: "inherit" }} onClick={() => onGo("age")}>
              What changed and what didn’t, in Age
            </button>
          </PanelNote>
        </section>
      )}

      {shown("timeline") && (
        <section className="panel span-12">
          <PanelHead title="Last modified by month" help="When your files were last changed. Tall bars mark big installs, copies or backups. Click a month to see the folders that hold those files.">
            <SegmentedControl label="Time span" size="sm" value={span} onChange={setSpan}>
              <SegmentedControlItem value="24" label="2y" />
              <SegmentedControlItem value="60" label="5y" />
              <SegmentedControlItem value="120" label="10y" />
              <SegmentedControlItem value="240" label="20y" />
            </SegmentedControl>
          </PanelHead>
          <Timeline months={s.months} span={Number(span)} onPick={(m) => onFolders({ kind: "filter", age: ageOfMonth(m) })} />
        </section>
      )}

      {shown("pareto") && (
        <section className={`panel ${shown("hotspots") ? "span-7" : "span-12"}`}>
          <PanelHead title="Concentration" help="How few folders hold most of the space. A steep climb is good news: a handful of places hold almost everything, so cleaning those is enough.">
            <div className="head-figs num">
              {[50, 80, 99].map((t, i) => (
                <span key={t} title={`Share of folders holding ${t}% of bytes`}>
                  <b>{pctOf(s.pareto_marks[[0, 1, 3][i]])}</b> → {t}%
                </span>
              ))}
              <span>
                <button className="link-btn" style={{ fontSize: 13 }} onClick={() => onFolders({ kind: "question", id: "biggest" })}>
                  See the biggest folders
                </button>
              </span>
            </div>
          </PanelHead>
          <Pareto points={s.pareto} marks={s.pareto_marks} />
        </section>
      )}

      {shown("hotspots") && (
        <section className={`panel ${shown("pareto") ? "span-5" : "span-12"}`}>
          <PanelHead title="Biggest hotspots" help="Hotspots are folders where the space really sits, not just the parent of one big subfolder. Start here if you need room fast.">
            <button className="link-btn" style={{ fontSize: 13 }} onClick={() => onFolders({ kind: "question", id: "hotspots" })}>
              See all
            </button>
          </PanelHead>
          {hot === null && <SkelBars n={8} />}
          <HBars
            items={(hot ?? []).map((f) => ({
              key: String(f.id),
              label: f.name,
              value: f.size,
              color: "var(--seq)",
              swatch: false,
              display: bytes(f.size),
              attrs: folderAttrs(f, bytes(f.size)),
              pick: { label: `Open ${f.name} in Folders`, run: () => onFolders({ kind: "open", id: f.id }) },
              tip: { title: f.path, rows: [["Size", bytes(f.size)], ["Files", int(f.files)], ["Share", pct(f.size, s.total)]] },
            }))}
          />
        </section>
      )}

      {shown("depth") && (
        <section className="panel span-12">
          <PanelHead title="Size by folder depth" help="How deep in the folder tree the files sit: depth 1 is the top level of the scan. A shallow peak means big files near the top; a deep peak means nested data. Click a level to see its folders.">
            <div className="head-figs num">
              <span>
                peak at depth <b>{maxDepth}</b>
              </span>
              <span>
                <b>{s.depth.length - 1}</b> levels deep
              </span>
            </div>
          </PanelHead>
          <HBars
            items={s.depth.slice(0, 16).map((d, i) => ({
              key: String(i),
              label: `Depth ${i}`,
              value: d.bytes,
              color: "var(--seq)",
              swatch: false,
              display: bytes(d.bytes),
              pick: i > 0 && d.bytes > 0 ? { label: `Show depth ${i} in Folders`, run: () => onFolders({ kind: "depth", depth: i }) } : undefined,
              tip: { title: `Depth ${i}`, rows: [["Size", bytes(d.bytes)], ["Folders", int(d.folders)]] },
            }))}
          />
        </section>
      )}
    </div>
  );
}
