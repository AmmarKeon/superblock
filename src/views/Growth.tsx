import { Branches, Plot } from "@lucasmarkes/hairline/react";
import { Button } from "@astryxdesign/core/Button";
import type { Growth } from "../lib/api";
import { ago, bytes, date, int, plural, signedBytes } from "../lib/format";
import { GREW, SHRANK } from "../lib/palette";
import { useShown, type WidgetDef } from "../lib/ui";
import { PanelHead, PanelNote } from "../components/Help";
import { pickKey } from "../charts/HBars";
import type { FolderIntent } from "./Folders";
import { HistoryLine } from "../charts/svg";
import { useTip } from "../charts/tip";
import { Fig } from "./Overview";
import { Art } from "../components/Art";
import { folderAttrs } from "../components/FolderMenu";

export const GROWTH_WIDGETS: WidgetDef[] = [
  { id: "figures", label: "Totals", group: "Numbers", simple: true },
  { id: "history", label: "Size across scans", group: "Charts" },
  { id: "changes", label: "What changed", group: "Charts", simple: true },
];

export function GrowthView({ growth: g, onRescan, onFolders }: { growth: Growth | null | undefined; onRescan: () => void; onFolders: (i: FolderIntent) => void }) {
  const shown = useShown("growth");
  if (g === undefined) {
    return (
      <div className="panel" aria-busy="true" style={{ display: "grid", gap: 12 }}>
        <div className="skel" style={{ height: 22, width: "60%" }} />
        <div className="skel" style={{ height: 200 }} />
      </div>
    );
  }
  if (!g || !g.prev_at) {
    return (
      <div className="panel">
        <div className="state-box" style={{ padding: "40px 20px" }}>
          <Art figure={Plot} width={240} label="A bar chart" plate="var(--surface)" />
          <h2>No earlier scan of this location</h2>
          <span className="muted">Growth compares two scans of the same place: a drive, all drives, or one exact folder. Scan it again later to compare.</span>
          <Button label="Rescan now" variant="primary" size="sm" onClick={onRescan} />
        </div>
      </div>
    );
  }
  const net = g.total - g.prev_total;
  return (
    <div className="grid">
      {shown("figures") && (
        <section className="panel span-12">
          <div className="figures">
            <Fig label="Compared with" value={date(g.prev_at)} sub={ago(g.prev_at)} />
            <Fig label="Net change" value={signedBytes(net)} sub={net === 0 ? "no change" : undefined} />
            <Fig label="Added" value={bytes(g.grew)} count={g.grew} />
            <Fig label="Freed" value={bytes(g.shrank)} count={g.shrank} />
            <Fig label="New folders" value={int(g.new_folders)} count={g.new_folders} sub="1 MB or more" />
            <Fig label="Removed folders" value={int(g.gone_folders)} count={g.gone_folders} sub="1 MB or more" />
          </div>
          <PanelNote about="these numbers">
            Added and Freed can both be large while the net change is small: you deleted one thing and something else grew.
          </PanelNote>
        </section>
      )}

      {shown("history") && g.history.length > 1 && (
        <section className="panel span-12">
          <PanelHead title="Size across scans" help="The scanned total at every scan of this drive or folder.">
            <div className="head-figs num">
              <span>
                <b>{plural(g.history.length, "scan")}</b>
              </span>
            </div>
          </PanelHead>
          <HistoryLine history={g.history} />
        </section>
      )}

      {shown("changes") && (
        <section className="panel span-12">
          <PanelHead title="What changed" help="Folders that changed by 1 MB or more since the earlier scan. Click a row to open that folder in Folders. Right-click for more.">
            <div className="legend" style={{ marginTop: 0 }}>
              <span>
                <i className="swatch" style={{ background: GREW }} aria-hidden="true" />
                Grew
              </span>
              <span>
                <i className="swatch" style={{ background: SHRANK }} aria-hidden="true" />
                Shrank
              </span>
            </div>
          </PanelHead>
          <Diverging rows={g.rows.slice(0, 40)} onPick={(r) => onFolders({ kind: "growth", path: r.path, delta: r.delta })} />
          <PanelNote about="this list">
            A parent folder stays hidden when one subfolder explains most of its change, so the list points at the real cause.
          </PanelNote>
        </section>
      )}
    </div>
  );
}

function Diverging({ rows, onPick }: { rows: Growth["rows"]; onPick: (r: Growth["rows"][number]) => void }) {
  const { show, hide, node } = useTip();
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.delta)));
  if (!rows.length)
    return (
      <div className="state-box">
        <Art figure={Branches} width={110} label="A branch that merged back" plate="var(--surface)" />
        <span className="muted">No change over 1 MB</span>
      </div>
    );
  return (
    <div className="hbars" onPointerLeave={hide}>
      {rows.map((r) => {
        const w = (Math.abs(r.delta) / max) * 50;
        const name = r.path.split(/[\\/]/).filter(Boolean).pop() ?? r.path;
        return (
          <div
            key={r.path}
            className="hbar diverging pickable"
            {...folderAttrs({ path: r.path, name }, signedBytes(r.delta))}
            role="button"
            tabIndex={0}
            aria-label={`Open ${name} in Folders`}
            onClick={() => onPick(r)}
            onKeyDown={pickKey(() => onPick(r))}
            onPointerMove={(e) =>
              show(e, {
                title: r.path,
                rows: [
                  ["Before", bytes(r.before)],
                  ["After", bytes(r.after)],
                  ["Change", signedBytes(r.delta)],
                ],
              })
            }
          >
            <div className="name" title={r.path}>
              <span>{name}</span>
            </div>
            <div className="track" style={{ position: "relative" }}>
              <div style={{ position: "absolute", left: "50%", top: -3, bottom: -3, width: 1, background: "var(--centre-line)" }} />
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  [r.delta > 0 ? "left" : "right"]: "calc(50% + 1px)",
                  width: `${Math.max(0.3, w)}%`,
                  background: r.delta > 0 ? GREW : SHRANK,
                  borderRadius: r.delta > 0 ? "0 4px 4px 0" : "4px 0 0 4px",
                }}
              />
            </div>
            <div className="val">{signedBytes(r.delta)}</div>
          </div>
        );
      })}
      {node}
    </div>
  );
}
