import { useEffect, useState } from "react";
import { Settle } from "@lucasmarkes/hairline/react";
import { api, type FolderRow, type Summary } from "../lib/api";
import { ago, bytes, int, pct } from "../lib/format";
import { AGES, CATS } from "../lib/palette";
import { useShown, useUi, type WidgetDef } from "../lib/ui";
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

function useTop(sort: "dormant" | "cold", scanId: number) {
  const [rows, setRows] = useState<FolderRow[] | null>(null);
  useEffect(() => {
    setRows(null);
    api
      .top({ mode: sort === "dormant" ? "total" : "hotspot", sort, limit: 12 })
      .then((r) => setRows(r.rows))
      .catch(() => setRows([]));
  }, [sort, scanId]);
  return rows;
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
  const shown = useShown("age");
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
            <Fig label="Dormant folders" value={bytes(s.dormant_bytes)} sub={`${int(s.dormant_folders)} folders, nothing inside changed 1y+`} />
            <Fig label="Old files 1y+" value={bytes(old)} sub={`${pct(old, s.total)} of scanned`} />
            <Fig label="Old files 3y+" value={bytes(s.ages[5])} sub={`${pct(s.ages[5], s.total)} of scanned`} />
            <Fig label="Changed this month" value={bytes(s.ages[0] + s.ages[1])} sub={`${pct(s.ages[0] + s.ages[1], s.total)} of scanned`} />
          </div>
        </section>
      )}

      {shown("buckets") && (
        <section className={`panel ${shown("heatmap") ? "span-5" : "span-12"}`}>
          <div className="panel-head">
            <h2>Bytes by last modified</h2>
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
            <h2>File type × last modified</h2>
          </div>
          <div className="table-wrap">
            <Heatmap rows={rows} cols={AGES.map((a) => ({ name: a.name, short: a.short }))} values={s.age_cat.map((col) => rows.map((r) => col[r.i]))} />
          </div>
        </section>
      )}

      {shown("dormant") && (
        <section className={`panel ${shown("oldfiles") ? "span-6" : "span-12"}`}>
          <div className="panel-head">
            <h2>Dormant folders</h2>
            <span className="faint" style={{ fontSize: 12 }}>
              nothing inside changed 1y+
            </span>
          </div>
          {dormant === null && <SkelBars n={8} />}
          {dormant?.length === 0 && (
            <div className="state-box">
              <Art figure={Settle} width={100} label="Settled layers" plate="var(--surface)" />
              <span className="muted">None</span>
            </div>
          )}
          {dormant && <FolderBars rows={dormant} color={AGES[5].color} valueLabel="Dormant size" />}
        </section>
      )}

      {shown("oldfiles") && (
        <section className={`panel ${shown("dormant") ? "span-6" : "span-12"}`}>
          <div className="panel-head">
            <h2>Most old files</h2>
            <span className="faint" style={{ fontSize: 12 }}>
              files unchanged 1y+, folder may be active
            </span>
          </div>
          {oldest === null && <SkelBars n={8} />}
          {oldest && <FolderBars rows={oldest} color={AGES[4].color} valueLabel="Old files" />}
        </section>
      )}
    </div>
  );
}
