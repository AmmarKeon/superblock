import { useEffect, useState } from "react";
import { Plug, Rail, Settle } from "@lucasmarkes/hairline/react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { usePref } from "../lib/prefs";
import { anyOpened, noOpenedReason, openedNote } from "../lib/opened";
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

type TopSort = "dormant" | "cold" | "unopened" | "notopened";

function useTop(sort: TopSort, scanId: number) {
  const [rows, setRows] = useState<FolderRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setRows(null);
    setFailed(false);
    api
      .top({ mode: sort === "dormant" || sort === "unopened" ? "total" : "hotspot", sort, limit: 12 })
      .then((r) => setRows(r.rows))
      .catch(() => {
        setRows([]);
        setFailed(true);
      });
  }, [sort, scanId, retry]);
  return { rows, failed, retry: () => setRetry((n) => n + 1) };
}

function FolderBars({ rows, color, valueLabel, onOpen, opened = false }: { rows: FolderRow[]; color: string; valueLabel: string; onOpen: (id: number) => void; opened?: boolean }) {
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
            opened ? ["Last opened inside", ago(f.newest_used)] : ["Last change inside", ago(f.newest)],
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
  const canOpened = anyOpened(s);
  const [pick, setPick] = usePref<"changed" | "opened">("age-by", "changed");
  const opened = canOpened && pick === "opened";
  const dormant = useTop(opened ? "unopened" : "dormant", scanId);
  const oldest = useTop(opened ? "notopened" : "cold", scanId);
  const ages = opened ? s.used_ages : s.ages;
  const ageCat = opened ? s.used_age_cat : s.age_cat;
  const total = opened ? s.used_total : s.total;
  const old = ages[4] + ages[5];
  const note = opened ? openedNote(s) : "";
  const by = opened ? "last opened" : "last modified";
  const rows = CATS.map((c, i) => ({ name: c.name, color: c.color, i })).filter((r) => !hiddenCats.includes(r.i));

  return (
    <div className="grid">
      <section className="panel span-12">
        <div className="panel-head">
          <div>
            <SegmentedControl label="Age measure" size="sm" value={opened ? "opened" : "changed"} onChange={(v) => setPick(v as "changed" | "opened")}>
              <SegmentedControlItem value="changed" label="Last changed" />
              <SegmentedControlItem value="opened" label="Last opened" />
            </SegmentedControl>
            <p className="panel-sub" style={{ marginTop: 8 }}>
              {pick === "opened" && !canOpened
                ? `Last opened isn't available here: ${noOpenedReason(s)} Showing last changed.`
                : opened
                  ? `When files were last opened, as the system recorded it. ${note}`.trim()
                  : "When files were last written to. Last opened can differ: a photo you look at every week may not have changed in years."}
            </p>
          </div>
        </div>
      </section>

      {shown("figures") && (
        <section className="panel span-12">
          <div className="figures">
            {opened ? (
              <Fig label="Not opened in a year" value={bytes(s.unopened_bytes)} count={s.unopened_bytes} sub={`${plural(s.unopened_folders, "folder")}, nothing inside opened`} />
            ) : (
              <Fig label="Not changed in a year" value={bytes(s.dormant_bytes)} count={s.dormant_bytes} sub={`${plural(s.dormant_folders, "folder")}, nothing inside changed`} />
            )}
            <Fig label={opened ? "Files not opened" : "Old files"} value={bytes(old)} count={old} sub={`${pct(old, total)} of scanned, over a year`} />
            <Fig label={opened ? "Not opened in 3 years" : "Very old files"} value={bytes(ages[5])} count={ages[5]} sub={`${pct(ages[5], total)} of scanned, over 3 years`} />
            <Fig label={opened ? "Opened this month" : "Changed this month"} value={bytes(ages[0] + ages[1])} count={ages[0] + ages[1]} sub={`${pct(ages[0] + ages[1], total)} of scanned`} />
          </div>
          <PanelNote about="these numbers">
            {opened
              ? "Files not opened in a year can sit inside folders you still use. Folders not opened in a year had nothing inside opened at all, a stronger sign than not changed."
              : "Old files can sit inside busy folders. Folders not changed in a year had nothing inside changed at all: the safest ones to archive or clear out."}
          </PanelNote>
        </section>
      )}

      {shown("buckets") && (
        <section className={`panel ${shown("heatmap") ? "span-5" : "span-12"}`}>
          <PanelHead
            title={`Size by ${by}`}
            help={`When your files were last ${opened ? "opened" : "changed"}, from this week to over 3 years ago.${opened ? "" : " Click a row to see the folders holding those files."}`}
          />
          <HBars
            items={AGES.map((a, i) => ({
              key: a.name,
              label: a.name,
              value: ages[i],
              color: a.color,
              display: bytes(ages[i]),
              // Folders filters by last modified only, so the link is offered for that measure.
              pick: !opened && ages[i] > 0 ? { label: `Show files last modified ${a.name.toLowerCase()} in Folders`, run: () => onFolders({ kind: "filter", age: i }) } : undefined,
              tip: { title: `${opened ? "Last opened" : "Last modified"} ${a.name.toLowerCase()}`, rows: [["Size", bytes(ages[i])], ["Share", pct(ages[i], total)]] },
            }))}
          />
        </section>
      )}

      {shown("heatmap") && (
        <section className={`panel ${shown("buckets") ? "span-7" : "span-12"}`}>
          <PanelHead
            title={`File type × ${by}`}
            help={`Which kinds of files go stale. Bright old cells are footage, photos or leftovers worth reviewing.${opened ? "" : " Click a cell to see those folders."}`}
          />
          <div className="table-wrap">
            <Heatmap
              rows={rows}
              cols={AGES.map((a) => ({ name: a.name, short: a.short }))}
              values={ageCat.map((col) => rows.map((r) => col[r.i]))}
              onPick={opened ? undefined : (ri, ci) => onFolders({ kind: "filter", cat: rows[ri].i, age: ci })}
            />
          </div>
        </section>
      )}

      {shown("dormant") && (
        <section className={`panel ${shown("oldfiles") ? "span-6" : "span-12"}`}>
          <PanelHead
            title={opened ? "Folders not opened in a year" : "Folders not changed in a year"}
            help={`Nothing anywhere inside these folders was ${opened ? "opened" : "changed"} in over a year, so they are good candidates to archive. Click one to open it. Right-click for more.`}
          >
            {!opened && (
              <button className="link-btn" style={{ fontSize: 13 }} onClick={() => onFolders({ kind: "question", id: "unchanged" })}>
                See all
              </button>
            )}
          </PanelHead>
          {dormant.rows === null && <SkelBars n={8} />}
          {dormant.rows?.length === 0 && !dormant.failed && (
            <div className="state-box">
              <Art figure={Settle} width={100} label="Settled layers" plate="var(--surface)" />
              <span className="muted">{opened ? "None: something inside every folder was opened in the last year" : "None: something inside every folder changed in the last year"}</span>
            </div>
          )}
          {dormant.failed && (
            <div className="state-box">
              <Art figure={Plug} width={80} label="An unplugged cable" plate="var(--surface)" />
              <span className="muted">Couldn't load the folders not {opened ? "opened" : "changed"} in a year.</span>
              <button className="link-btn" onClick={dormant.retry}>Try again</button>
            </div>
          )}
          {dormant.rows && dormant.rows.length > 0 && (
            <FolderBars rows={dormant.rows} color={AGES[5].color} valueLabel={opened ? "Not opened in a year" : "Not changed in a year"} opened={opened} onOpen={(id) => onFolders({ kind: "open", id })} />
          )}
        </section>
      )}

      {shown("oldfiles") && (
        <section className={`panel ${shown("dormant") ? "span-6" : "span-12"}`}>
          <PanelHead
            title={opened ? "Folders with the most files not opened" : "Folders with the most old files"}
            help={`${opened ? "Files not opened in a year" : "Old files"} can sit inside folders that are still in use, so check before deleting. Click a folder to open it.`}
          >
            {!opened && (
              <button className="link-btn" style={{ fontSize: 13 }} onClick={() => onFolders({ kind: "question", id: "old" })}>
                See all
              </button>
            )}
          </PanelHead>
          {oldest.rows === null && <SkelBars n={8} />}
          {oldest.rows?.length === 0 && !oldest.failed && (
            <div className="state-box">
              <Art figure={Rail} width={100} label="Bare hangers on a rail" plate="var(--surface)" />
              <span className="muted">{opened ? "None: no folder holds files not opened in a year" : "None: no folder holds files older than a year"}</span>
            </div>
          )}
          {oldest.failed && (
            <div className="state-box">
              <Art figure={Plug} width={80} label="An unplugged cable" plate="var(--surface)" />
              <span className="muted">Couldn't load the folders with {opened ? "files not opened" : "old files"}.</span>
              <button className="link-btn" onClick={oldest.retry}>Try again</button>
            </div>
          )}
          {oldest.rows && oldest.rows.length > 0 && (
            <FolderBars rows={oldest.rows} color={AGES[4].color} valueLabel={opened ? "Not opened" : "Old files"} opened={opened} onOpen={(id) => onFolders({ kind: "open", id })} />
          )}
        </section>
      )}
    </div>
  );
}
