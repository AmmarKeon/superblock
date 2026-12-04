import { useEffect, useState } from "react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { api, type FolderRow, type Summary } from "../lib/api";
import { bytes, compact, int, pct, pctOf, plural } from "../lib/format";
import { CATS } from "../lib/palette";
import { useUi, useShownLevel, type WidgetDef } from "../lib/ui";
import { SegBar, type Seg } from "../charts/SegBar";
import { HBars, SkelBars } from "../charts/HBars";
import { Pareto, Timeline } from "../charts/svg";
import { CatLegend } from "../components/ToggleLegend";
import { folderAttrs } from "../components/FolderMenu";

export const OVERVIEW_WIDGETS: WidgetDef[] = [
  { id: "composition", label: "Composition", group: "Charts" },
  { id: "timeline", label: "Last modified by month", group: "Charts" },
  { id: "pareto", label: "Concentration", group: "Charts" },
  { id: "depth", label: "Bytes by depth", group: "Charts" },
  { id: "hotspots", label: "Biggest hotspots", group: "Lists" },
  { id: "n-scanned", label: "Scanned", group: "Numbers" },
  { id: "n-files", label: "Files", group: "Numbers" },
  { id: "n-folders", label: "Folders", group: "Numbers" },
  { id: "n-old", label: "Old files", group: "Numbers" },
  { id: "n-dormant", label: "Dormant folders", group: "Numbers" },
  { id: "n-hotspots", label: "Hotspots", group: "Numbers" },
  { id: "n-exts", label: "File extensions", group: "Numbers" },
  { id: "n-empty", label: "Empty folders", group: "Numbers" },
  { id: "n-cloud", label: "Cloud-only files", group: "Numbers" },
  { id: "n-hidden", label: "Not visible to the scan", group: "Numbers" },
  { id: "n-double", label: "Counted more than once", group: "Numbers" },
  { id: "n-skipped", label: "Skipped folders", group: "Numbers" },
];

/** Widgets shown in Essentials mode. Everything else appears under All. */
const OVERVIEW_ESSENTIALS = [
  "composition",
  "hotspots",
  "n-scanned",
  "n-files",
  "n-folders",
  "n-old",
  "n-dormant",
  "n-cloud",
  "n-hidden",
  "n-double",
  "n-skipped",
];

export function Fig({ label, value, sub, title }: { label: string; value: string; sub?: string; title?: string }) {
  const m = /^(\S+) (B|KB|MB|GB|TB|PB|EB|ZB)$/.exec(value);
  const [v, u] = m ? [m[1], m[2]] : [value, ""];
  return (
    <div className="figure" title={title}>
      <div className="label">{label}</div>
      <div className="value">
        {v}
        {u && <span className="unit">{u}</span>}
      </div>
      {sub && <div className="sub num">{sub}</div>}
    </div>
  );
}

export function Overview({ summary: s, onGo }: { summary: Summary; onGo: (tab: string) => void }) {
  const shown = useShownLevel("overview", OVERVIEW_ESSENTIALS);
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
  }));
  if (hidden > 0) {
    segs.push({ value: hidden, color: "var(--space-hidden)", tip: { title: "Not visible to the scan", rows: [["Size", bytes(hidden)]] } });
  }
  if (s.disk_free) {
    segs.push({ value: s.disk_free, color: "var(--space-free)", tip: { title: "Free", rows: [["Size", bytes(s.disk_free)]] } });
  }

  const figs: [string, React.ReactNode][] = [
    ["n-scanned", <Fig label="Scanned" value={bytes(s.total)} sub={s.disk_total ? `${pct(s.total, s.disk_total)} of capacity` : undefined} />],
    ["n-files", <Fig label="Files" value={compact(s.files)} sub={s.files ? `${bytes(s.total / s.files)} average` : "no files"} />],
    ["n-folders", <Fig label="Folders" value={compact(s.dirs)} sub={s.dirs ? `${compact(s.files / s.dirs)} files each` : undefined} />],
    [
      "n-old",
      <Fig
        label="Old files"
        value={bytes(old)}
        sub={`${pct(old, s.total)}, unchanged 1y+`}
        title="Files whose last write is over a year ago. Their folders may still hold newer files."
      />,
    ],
    [
      "n-dormant",
      <Fig
        label="Dormant folders"
        value={bytes(s.dormant_bytes)}
        sub={`${plural(s.dormant_folders, "folder")}, nothing inside changed 1y+`}
        title="Folders where no file anywhere inside was written in the last year."
      />,
    ],
    ["n-hotspots", <Fig label="Hotspots" value={int(s.hotspots)} sub="no child holds half" />],
    ["n-exts", <Fig label="File extensions" value={plural(s.ext_count, "extension")} />],
    ["n-empty", <Fig label="Empty folders" value={compact(s.empty_folders)} />],
    ["n-cloud", <Fig label="Cloud-only files" value={bytes(s.cloud_bytes)} sub={plural(s.cloud_files, "placeholder")} />],
    ...(hidden > 0 ? ([["n-hidden", <Fig label="Not visible to the scan" value={bytes(hidden)} sub={plural(s.denied, "folder") + " not readable"} />]] as [string, React.ReactNode][]) : []),
    ...(double > 0
      ? ([["n-double", <Fig label="Counted more than once" value={bytes(double)} sub="hard-linked files" title="Hard-linked files (common in Windows system folders) are counted once per link." />]] as [string, React.ReactNode][])
      : []),
    ...(s.excluded.length ? ([["n-skipped", <Fig label="Skipped folders" value={plural(s.excluded.length, "folder")} />]] as [string, React.ReactNode][]) : []),
  ];
  const visibleFigs = figs.filter(([id]) => shown(id));
  const maxDepth = s.depth.reduce((best, d, i, arr) => (d.bytes > arr[best].bytes ? i : best), 0);

  return (
    <div className="grid">
      {shown("composition") && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>Composition</h2>
              <p className="panel-sub">What kinds of files use space. Switch a type off to see the rest without it.</p>
            </div>
            <div className="head-figs num">
              <span>
                <b>{bytes(visibleBytes)}</b> shown
              </span>
              <span>
                <b>{pct(visibleBytes, s.total)}</b> of scanned
              </span>
              <span>
                <b>{compact(visibleFiles)}</b> files
              </span>
              <span>
                <button className="link-btn" style={{ fontSize: 13 }} onClick={() => onGo("types")}>
                  Full breakdown
                </button>
              </span>
            </div>
          </div>
          <SegBar segs={segs} height={28} />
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
          <p className="panel-sub" style={{ marginTop: 16 }}>
            Old files are unchanged for over a year, even inside busy folders. Dormant folders had nothing inside changed for a year — the safest bets to archive.{" "}
            <button className="link-btn" style={{ fontSize: "inherit" }} onClick={() => onGo("age")}>
              What changed and what didn’t, in Age
            </button>
          </p>
        </section>
      )}

      {shown("timeline") && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>Last modified by month</h2>
              <p className="panel-sub">When your data was last written. Tall bars mark big installs, copies or backups.</p>
            </div>
            <SegmentedControl label="Time span" size="sm" value={span} onChange={setSpan}>
              <SegmentedControlItem value="24" label="2y" />
              <SegmentedControlItem value="60" label="5y" />
              <SegmentedControlItem value="120" label="10y" />
              <SegmentedControlItem value="240" label="20y" />
            </SegmentedControl>
          </div>
          <Timeline months={s.months} span={Number(span)} />
        </section>
      )}

      {shown("pareto") && (
        <section className={`panel ${shown("hotspots") ? "span-7" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>Concentration</h2>
              <p className="panel-sub">How few folders hold most of the bytes. A steep climb is good news: a handful of places hold almost everything.</p>
            </div>
            <div className="head-figs num">
              {[50, 80, 99].map((t, i) => (
                <span key={t} title={`Share of folders holding ${t}% of bytes`}>
                  <b>{pctOf(s.pareto_marks[[0, 1, 3][i]])}</b> → {t}%
                </span>
              ))}
            </div>
          </div>
          <Pareto points={s.pareto} marks={s.pareto_marks} />
        </section>
      )}

      {shown("hotspots") && (
        <section className={`panel ${shown("pareto") ? "span-5" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>Biggest hotspots</h2>
              <p className="panel-sub">Where space actually lives, skipping parent chains. Start here if you need room fast.</p>
            </div>
            <button className="link-btn" style={{ fontSize: 13 }} onClick={() => onGo("folders")}>
              See all
            </button>
          </div>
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
              tip: { title: f.path, rows: [["Size", bytes(f.size)], ["Files", int(f.files)], ["Share", pct(f.size, s.total)]] },
            }))}
          />
        </section>
      )}

      {shown("depth") && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>Bytes by depth</h2>
              <p className="panel-sub">Which level of the folder tree holds files directly. Shallow peaks mean big files near the top; deep peaks mean nested data.</p>
            </div>
            <div className="head-figs num">
              <span>
                peak at depth <b>{maxDepth}</b>
              </span>
              <span>
                <b>{s.depth.length - 1}</b> levels deep
              </span>
            </div>
          </div>
          <HBars
            items={s.depth.slice(0, 16).map((d, i) => ({
              key: String(i),
              label: `Depth ${i}`,
              value: d.bytes,
              color: "var(--seq)",
              swatch: false,
              display: bytes(d.bytes),
              tip: { title: `Depth ${i}`, rows: [["Bytes", bytes(d.bytes)], ["Folders", int(d.folders)]] },
            }))}
          />
        </section>
      )}
    </div>
  );
}
