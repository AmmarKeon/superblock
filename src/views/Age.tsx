import { useEffect, useState } from "react";
import { Settle } from "@lucasmarkes/hairline/react";
import { api, type FolderRow, type Summary } from "../lib/api";
import { ago, bytes, int, pct, plural } from "../lib/format";
import { AGES, CATS } from "../lib/palette";
import { useShown, useUi, type WidgetDef } from "../lib/ui";
import { HBars, SkelBars } from "../charts/HBars";
import { Heatmap } from "../charts/svg";
import { Fig } from "./Overview";
import { folderAttrs } from "../components/FolderMenu";
import { Art } from "../components/Art";
import { PanelHead, PanelNote } from "../components/Help";
import type { FolderIntent } from "./Folders";

export const AGE_WIDGETS: WidgetDef[] = [
  { id: "figures", label: "Totals", group: "Numbers", simple: true },
  { id: "buckets", label: "Size by last modified", group: "Charts", simple: true },
  { id: "heatmap", label: "File type × last modified", group: "Charts" },
  { id: "dormant", label: "Folders not changed in a year", group: "Lists", simple: true },
  { id: "oldfiles", label: "Folders with the most old files", group: "Lists", simple: true },
];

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

function FolderBars({ rows, color, valueLabel, onOpen }: { rows: FolderRow[]; color: string; valueLabel: string; onOpen: (id: number) => void }) {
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
        pick: { label: `Open ${f.name} in Folders`, run: () => onOpen(f.id) },
        tip: {
          title: f.path,
          rows: [
            [valueLabel, bytes(f.key)],
            ["Folder size", bytes(f.size)],
            ["Last change inside", ago(f.newest)],
            ["Files", int(f.files)],
          ],
        },
      }))}
    />
  );
}

export function Age({ summary: s, scanId, onFolders }: { summary: Summary; scanId: number; onFolders: (i: FolderIntent) => void }) {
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
            <Fig label="Not changed in a year" value={bytes(s.dormant_bytes)} sub={`${plural(s.dormant_folders, "folder")}, nothing inside changed`} />
            <Fig label="Old files" value={bytes(old)} sub={`${pct(old, s.total)} of scanned, over a year`} />
            <Fig label="Very old files" value={bytes(s.ages[5])} sub={`${pct(s.ages[5], s.total)} of scanned, over 3 years`} />
            <Fig label="Changed this month" value={bytes(s.ages[0] + s.ages[1])} sub={`${pct(s.ages[0] + s.ages[1], s.total)} of scanned`} />
          </div>
          <PanelNote about="these numbers">
            Old files can sit inside busy folders. Folders not changed in a year had nothing inside changed at all: the safest ones to archive or clear out.
          </PanelNote>
        </section>
      )}

      {shown("buckets") && (
        <section className={`panel ${shown("heatmap") ? "span-5" : "span-12"}`}>
          <PanelHead title="Size by last modified" help="When your files were last changed, from this week to over 3 years ago. Click a row to see the folders holding those files." />
          <HBars
            items={AGES.map((a, i) => ({
              key: a.name,
              label: a.name,
              value: s.ages[i],
              color: a.color,
              display: bytes(s.ages[i]),
              pick: s.ages[i] > 0 ? { label: `Show files last modified ${a.name.toLowerCase()} in Folders`, run: () => onFolders({ kind: "filter", age: i }) } : undefined,
              tip: { title: `Last modified ${a.name.toLowerCase()}`, rows: [["Size", bytes(s.ages[i])], ["Share", pct(s.ages[i], s.total)]] },
            }))}
          />
        </section>
      )}

      {shown("heatmap") && (
        <section className={`panel ${shown("buckets") ? "span-7" : "span-12"}`}>
          <PanelHead title="File type × last modified" help="Which kinds of files go stale. Bright old cells are footage, photos or leftovers worth reviewing. Click a cell to see those folders." />
          <div className="table-wrap">
            <Heatmap
              rows={rows}
              cols={AGES.map((a) => ({ name: a.name, short: a.short }))}
              values={s.age_cat.map((col) => rows.map((r) => col[r.i]))}
              onPick={(ri, ci) => onFolders({ kind: "filter", cat: rows[ri].i, age: ci })}
            />
          </div>
        </section>
      )}

      {shown("dormant") && (
        <section className={`panel ${shown("oldfiles") ? "span-6" : "span-12"}`}>
          <PanelHead title="Folders not changed in a year" help="Nothing anywhere inside these folders changed in over a year, so they are good candidates to archive. Click one to open it. Right-click for more.">
            <button className="link-btn" style={{ fontSize: 13 }} onClick={() => onFolders({ kind: "question", id: "unchanged" })}>
              See all
            </button>
          </PanelHead>
          {dormant.rows === null && <SkelBars n={8} />}
          {dormant.rows?.length === 0 && !dormant.failed && (
            <div className="state-box">
              <Art figure={Settle} width={100} label="Settled layers" plate="var(--surface)" />
              <span className="muted">None: something inside every folder changed in the last year</span>
            </div>
          )}
          {dormant.failed && (
            <div className="state-box">
              <span className="muted">Couldn't load the folders not changed in a year.</span>
              <button className="link-btn" onClick={dormant.retry}>Try again</button>
            </div>
          )}
          {dormant.rows && dormant.rows.length > 0 && <FolderBars rows={dormant.rows} color={AGES[5].color} valueLabel="Not changed in a year" onOpen={(id) => onFolders({ kind: "open", id })} />}
        </section>
      )}

      {shown("oldfiles") && (
        <section className={`panel ${shown("dormant") ? "span-6" : "span-12"}`}>
          <PanelHead title="Folders with the most old files" help="Old files can sit inside folders that are still in use, so check before deleting. Click a folder to open it.">
            <button className="link-btn" style={{ fontSize: 13 }} onClick={() => onFolders({ kind: "question", id: "old" })}>
              See all
            </button>
          </PanelHead>
          {oldest.rows === null && <SkelBars n={8} />}
          {oldest.rows?.length === 0 && !oldest.failed && (
            <div className="state-box">
              <Art figure={Settle} width={100} label="Settled layers" plate="var(--surface)" />
              <span className="muted">None: no folder holds files older than a year</span>
            </div>
          )}
          {oldest.failed && (
            <div className="state-box">
              <span className="muted">Couldn't load folders with old files.</span>
              <button className="link-btn" onClick={oldest.retry}>Try again</button>
            </div>
          )}
          {oldest.rows && oldest.rows.length > 0 && <FolderBars rows={oldest.rows} color={AGES[4].color} valueLabel="Old files" onOpen={(id) => onFolders({ kind: "open", id })} />}
        </section>
      )}
    </div>
  );
}
