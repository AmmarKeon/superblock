import { useEffect, useState } from "react";
import { Settle } from "@lucasmarkes/hairline/react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { usePref } from "../lib/prefs";
import { anyOpened, noOpenedReason, openedNote } from "../lib/opened";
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

function FolderBars({ rows, color, valueLabel, opened = false }: { rows: FolderRow[]; color: string; valueLabel: string; opened?: boolean }) {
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
            opened ? ["Last opened inside", ago(f.newest_used)] : ["Newest change inside", ago(f.newest)],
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
              <Fig label="Unopened folders" value={bytes(s.unopened_bytes)} sub={`${plural(s.unopened_folders, "folder")}, nothing inside opened 1y+`} />
            ) : (
              <Fig label="Dormant folders" value={bytes(s.dormant_bytes)} sub={`${plural(s.dormant_folders, "folder")}, nothing inside changed 1y+`} />
            )}
            <Fig label={opened ? "Not opened 1y+" : "Old files 1y+"} value={bytes(old)} sub={`${pct(old, total)} of scanned`} />
            <Fig label={opened ? "Not opened 3y+" : "Old files 3y+"} value={bytes(ages[5])} sub={`${pct(ages[5], total)} of scanned`} />
            <Fig label={opened ? "Opened this month" : "Changed this month"} value={bytes(ages[0] + ages[1])} sub={`${pct(ages[0] + ages[1], total)} of scanned`} />
          </div>
          <p className="panel-sub" style={{ marginTop: 16 }}>
            {opened
              ? "Files not opened in a year can sit inside folders you still use. Unopened folders had nothing inside opened for a year, which is a stronger sign than not changed."
              : "Old files can sit inside busy folders. Dormant folders had nothing inside changed for a year — the safest bets to archive or delete."}
          </p>
        </section>
      )}

      {shown("buckets") && (
        <section className={`panel ${shown("heatmap") ? "span-5" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>Bytes by {by}</h2>
              <p className="panel-sub">{opened ? "When your files were last opened" : "When your files were last written"}, from this week to over 3 years ago.</p>
            </div>
          </div>
          <HBars
            items={AGES.map((a, i) => ({
              key: a.name,
              label: a.name,
              value: ages[i],
              color: a.color,
              display: bytes(ages[i]),
              tip: { title: `${opened ? "Last opened" : "Last modified"} ${a.name.toLowerCase()}`, rows: [["Size", bytes(ages[i])], ["Share", pct(ages[i], total)]] },
            }))}
          />
        </section>
      )}

      {shown("heatmap") && (
        <section className={`panel ${shown("buckets") ? "span-7" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>File type × {by}</h2>
              <p className="panel-sub">Which kinds of data go stale. Bright old cells are footage, photos or leftovers worth reviewing.</p>
            </div>
          </div>
          <div className="table-wrap">
            <Heatmap rows={rows} cols={AGES.map((a) => ({ name: a.name, short: a.short }))} values={ageCat.map((col) => rows.map((r) => col[r.i]))} />
          </div>
        </section>
      )}

      {shown("dormant") && (
        <section className={`panel ${shown("oldfiles") ? "span-6" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>{opened ? "Unopened folders" : "Dormant folders"}</h2>
              <p className="panel-sub">Nothing anywhere inside {opened ? "was opened" : "changed"} in over a year. Right-click to archive or delete.</p>
            </div>
          </div>
          {dormant.rows === null && <SkelBars n={8} />}
          {dormant.rows?.length === 0 && !dormant.failed && (
            <div className="state-box">
              <Art figure={Settle} width={100} label="Settled layers" plate="var(--surface)" />
              <span className="muted">{opened ? "None — something in every folder was opened in the last year" : "None — everything was touched in the last year"}</span>
            </div>
          )}
          {dormant.failed && (
            <div className="state-box">
              <span className="muted">Couldn't load {opened ? "unopened" : "dormant"} folders.</span>
              <button className="link-btn" onClick={dormant.retry}>Try again</button>
            </div>
          )}
          {dormant.rows && dormant.rows.length > 0 && <FolderBars rows={dormant.rows} color={AGES[5].color} valueLabel={opened ? "Unopened size" : "Dormant size"} opened={opened} />}
        </section>
      )}

      {shown("oldfiles") && (
        <section className={`panel ${shown("dormant") ? "span-6" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>{opened ? "Folders with the most files not opened" : "Folders with the most old files"}</h2>
              <p className="panel-sub">{opened ? "Bytes not opened in a year, inside folders that may still be in use — review before deleting." : "Old bytes inside folders that may still be active — review before deleting."}</p>
            </div>
          </div>
          {oldest.rows === null && <SkelBars n={8} />}
          {oldest.rows?.length === 0 && !oldest.failed && (
            <div className="state-box">
              <Art figure={Settle} width={100} label="Settled layers" plate="var(--surface)" />
              <span className="muted">{opened ? "None — no folder holds files not opened in a year" : "None — no folders hold files older than a year"}</span>
            </div>
          )}
          {oldest.failed && (
            <div className="state-box">
              <span className="muted">Couldn't load folders with {opened ? "unopened" : "old"} files.</span>
              <button className="link-btn" onClick={oldest.retry}>Try again</button>
            </div>
          )}
          {oldest.rows && oldest.rows.length > 0 && <FolderBars rows={oldest.rows} color={AGES[4].color} valueLabel={opened ? "Not opened" : "Old files"} opened={opened} />}
        </section>
      )}
    </div>
  );
}
