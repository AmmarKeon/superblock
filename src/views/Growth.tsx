import { Plot } from "@lucasmarkes/hairline/react";
import { Button } from "@astryxdesign/core/Button";
import type { Growth } from "../lib/api";
import { ago, bytes, date, int, plural, signedBytes } from "../lib/format";
import { GREW, SHRANK } from "../lib/palette";
import { useShown, type WidgetDef } from "../lib/ui";
import { HistoryLine } from "../charts/svg";
import { useTip } from "../charts/tip";
import { Fig } from "./Overview";
import { Art } from "../components/Art";
import { folderAttrs } from "../components/FolderMenu";

export const GROWTH_WIDGETS: WidgetDef[] = [
  { id: "figures", label: "Totals", group: "Numbers" },
  { id: "history", label: "Size across scans", group: "Charts" },
  { id: "changes", label: "What changed", group: "Charts" },
];

export function GrowthView({ growth: g, onRescan }: { growth: Growth | null | undefined; onRescan: () => void }) {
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
          <span className="muted">Growth compares two scans of the same target — a drive, All drives, or one exact folder. Scan it again later to compare.</span>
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
            <Fig label="Added" value={bytes(g.grew)} />
            <Fig label="Freed" value={bytes(g.shrank)} />
            <Fig label="New folders" value={int(g.new_folders)} sub="over 1 MB" />
            <Fig label="Gone folders" value={int(g.gone_folders)} sub="over 1 MB" />
          </div>
          <p className="panel-sub" style={{ marginTop: 16 }}>
            Added and Freed can both be large while the net change is small — you deleted one thing and something else grew.
          </p>
        </section>
      )}

      {shown("history") && g.history.length > 1 && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>Size across scans</h2>
              <p className="panel-sub">The scanned total at every scan of this target.</p>
            </div>
            <div className="head-figs num">
              <span>
                <b>{plural(g.history.length, "scan")}</b>
              </span>
            </div>
          </div>
          <HistoryLine history={g.history} />
        </section>
      )}

      {shown("changes") && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>What changed</h2>
              <p className="panel-sub">Folders that changed by 1 MB or more. Right-click any row for actions.</p>
            </div>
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
          </div>
          <Diverging rows={g.rows.slice(0, 40)} />
          <p className="panel-sub" style={{ marginTop: 12 }}>
            A parent folder stays hidden when one subfolder explains most of its change — the list points at the real cause.
          </p>
        </section>
      )}
    </div>
  );
}

function Diverging({ rows }: { rows: Growth["rows"] }) {
  const { show, hide, node } = useTip();
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.delta)));
  if (!rows.length) return <div className="state-box muted">No change over 1 MB</div>;
  return (
    <div className="hbars" onPointerLeave={hide}>
      {rows.map((r) => {
        const w = (Math.abs(r.delta) / max) * 50;
        const name = r.path.split(/[\\/]/).filter(Boolean).pop() ?? r.path;
        return (
          <div
            key={r.path}
            className="hbar diverging"
            {...folderAttrs({ path: r.path, name }, signedBytes(r.delta))}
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
