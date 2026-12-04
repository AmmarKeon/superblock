import { useEffect, useState } from "react";
import { Settle } from "@lucasmarkes/hairline/react";
import { api, type FolderRow, type Summary } from "../lib/api";
import { ago, bytes, int, pct, plural } from "../lib/format";
import { AGES, CATS } from "../lib/palette";
import { useShownLevel, useUi, type WidgetDef } from "../lib/ui";
import { HBars, SkelBars } from "../charts/HBars";
import { Heatmap } from "../charts/svg";
import { Fig } from "./Overview";
import { folderAttrs } from "../components/FolderMenu";
import { Art } from "../components/Art";

export const AGE_WIDGETS: WidgetDef[] = [
  { id: "figures", label: "Totals", group: "Numbers" },
  { id: "buckets", label: "Bytes by last modified", group: "Charts" },
  { id: "heatmap", label: "File type × last modified", group: "Charts" },
  { id: "dormant", label: "Dormant folders", group: "Lists" },
  { id: "oldfiles", label: "Folders with the most old files", group: "Lists" },
];

/** Widgets shown in Essentials mode. The heatmap stays under All. */
const AGE_ESSENTIALS = ["figures", "buckets", "dormant", "oldfiles"];

function useTop(sort: "dormant" | "cold", scanId: number) {
  const [rows, setRows] = useState<FolderRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setRows(null);
    setFailed(false);
    api
      .top({ mode: sort === "dormant" ? "total" : "hotspot", sort, limit: 12 })
      .then((r) => setRows(r.rows))
      .catch(() => {
        setRows([]);
        setFailed(true);
      });
  }, [sort, scanId, retry]);
  return { rows, failed, retry: () => setRetry((n) => n + 1) };
}

function FolderBars({ rows, color, valueLabel }: { rows: FolderRow[]; color: string; valueLabel: string }) {
  return (
    <HBars
      items={rows.map((f) => ({
        key: String(f.id),
        label: f.name,
        value: f.key,
        color,
        swatch: false,
        display: bytes(f.key),
        attrs: folderAttrs(f, bytes(f.size)),
        tip: {
          title: f.path,
          rows: [
            [valueLabel, bytes(f.key)],
            ["Folder size", bytes(f.size)],
            ["Newest change inside", ago(f.newest)],
            ["Files", int(f.files)],
          ],
        },
      }))}
    />
  );
}

export function Age({ summary: s, scanId }: { summary: Summary; scanId: number }) {
  const shown = useShownLevel("age", AGE_ESSENTIALS);
  const { hiddenCats } = useUi();
  const dormant = useTop("dormant", scanId);
  const oldest = useTop("cold", scanId);
  const old = s.ages[4] + s.ages[5];
  const rows = CATS.map((c, i) => ({ name: c.name, color: c.color, i })).filter((r) => !hiddenCats.includes(r.i));

  return (
    <div className="grid">
      {shown("figures") && (
        <section className="panel span-12">
          <div className="figures">
            <Fig label="Dormant folders" value={bytes(s.dormant_bytes)} sub={`${plural(s.dormant_folders, "folder")}, nothing inside changed 1y+`} />
            <Fig label="Old files 1y+" value={bytes(old)} sub={`${pct(old, s.total)} of scanned`} />
            <Fig label="Old files 3y+" value={bytes(s.ages[5])} sub={`${pct(s.ages[5], s.total)} of scanned`} />
            <Fig label="Changed this month" value={bytes(s.ages[0] + s.ages[1])} sub={`${pct(s.ages[0] + s.ages[1], s.total)} of scanned`} />
          </div>
          <p className="panel-sub" style={{ marginTop: 16 }}>
            Old files can sit inside busy folders. Dormant folders had nothing inside changed for a year — the safest bets to archive or delete.
          </p>
        </section>
      )}

      {shown("buckets") && (
        <section className={`panel ${shown("heatmap") ? "span-5" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>Bytes by last modified</h2>
              <p className="panel-sub">When your files were last written, from this week to over 3 years ago.</p>
            </div>
          </div>
          <HBars
            items={AGES.map((a, i) => ({
              key: a.name,
              label: a.name,
              value: s.ages[i],
              color: a.color,
              display: bytes(s.ages[i]),
              tip: { title: `Last modified ${a.name.toLowerCase()}`, rows: [["Size", bytes(s.ages[i])], ["Share", pct(s.ages[i], s.total)]] },
            }))}
          />
        </section>
      )}

      {shown("heatmap") && (
        <section className={`panel ${shown("buckets") ? "span-7" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>File type × last modified</h2>
              <p className="panel-sub">Which kinds of data go stale. Bright old cells are footage, photos or leftovers worth reviewing.</p>
            </div>
          </div>
          <div className="table-wrap">
            <Heatmap rows={rows} cols={AGES.map((a) => ({ name: a.name, short: a.short }))} values={s.age_cat.map((col) => rows.map((r) => col[r.i]))} />
          </div>
        </section>
      )}

      {shown("dormant") && (
        <section className={`panel ${shown("oldfiles") ? "span-6" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>Dormant folders</h2>
              <p className="panel-sub">Nothing anywhere inside changed in over a year. Right-click to archive or delete.</p>
            </div>
          </div>
          {dormant.rows === null && <SkelBars n={8} />}
          {dormant.rows?.length === 0 && !dormant.failed && (
            <div className="state-box">
              <Art figure={Settle} width={100} label="Settled layers" plate="var(--surface)" />
              <span className="muted">None — everything was touched in the last year</span>
            </div>
          )}
          {dormant.failed && (
            <div className="state-box">
              <span className="muted">Couldn't load dormant folders.</span>
              <button className="link-btn" onClick={dormant.retry}>Try again</button>
            </div>
          )}
          {dormant.rows && dormant.rows.length > 0 && <FolderBars rows={dormant.rows} color={AGES[5].color} valueLabel="Dormant size" />}
        </section>
      )}

      {shown("oldfiles") && (
        <section className={`panel ${shown("dormant") ? "span-6" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>Folders with the most old files</h2>
              <p className="panel-sub">Old bytes inside folders that may still be active — review before deleting.</p>
            </div>
          </div>
          {oldest.rows === null && <SkelBars n={8} />}
          {oldest.rows?.length === 0 && !oldest.failed && (
            <div className="state-box">
              <Art figure={Settle} width={100} label="Settled layers" plate="var(--surface)" />
              <span className="muted">None — no folders hold files older than a year</span>
            </div>
          )}
          {oldest.failed && (
            <div className="state-box">
              <span className="muted">Couldn't load folders with old files.</span>
              <button className="link-btn" onClick={oldest.retry}>Try again</button>
            </div>
          )}
          {oldest.rows && oldest.rows.length > 0 && <FolderBars rows={oldest.rows} color={AGES[4].color} valueLabel="Old files" />}
        </section>
      )}
    </div>
  );
}
