import { Terrain } from "@lucasmarkes/hairline/react";
import { Button } from "@astryxdesign/core/Button";
import type { Drive } from "../lib/api";
import { bytes, pct, plural } from "../lib/format";
import { folderAttrs } from "../components/FolderMenu";
import { Art } from "../components/Art";

const KIND: Record<string, string> = {
  fixed: "Local disk",
  removable: "Removable drive",
  network: "Network drive",
  ram: "RAM disk",
};

export function Home({
  drives,
  onAll,
  onDrive,
  onPick,
  error,
}: {
  drives: Drive[];
  onAll: () => void;
  onDrive: (d: Drive) => void;
  onPick: () => void;
  error: string | null;
}) {
  const list = drives.filter((d) => d.kind !== "optical");
  const total = list.reduce((a, d) => a + d.total, 0);
  const free = list.reduce((a, d) => a + d.free, 0);
  return (
    <div className="center-stage">
      <div className="stage">
        <Art figure={Terrain} width={320} label="Pillars rising and falling" plate="var(--bg)" />
        <div className="drive-cards">
          {list.length === 0 &&
            Array.from({ length: 3 }, (_, i) => <div key={i} className="skel" style={{ height: 132, borderRadius: 12 }} />)}
          {list.length > 1 && (
            <button className="drive-card all" onClick={onAll}>
              <div className="card-top">
                <span className="letter">All drives</span>
                <span className="faint num">{plural(list.length, "drive")}</span>
              </div>
              <div className={`meter${total && (total - free) / total > 0.9 ? " warn" : ""}`} role="progressbar" aria-label="All drives used space" aria-valuenow={total ? Math.round(((total - free) / total) * 100) : 0} aria-valuemin={0} aria-valuemax={100}>
                <i style={{ width: `${total ? ((total - free) / total) * 100 : 0}%` }} aria-hidden="true" />
              </div>
              <div className="num card-foot">
                {bytes(total - free)} <span className="faint">of {bytes(total)}</span>
              </div>
            </button>
          )}
          {list.map((d) => {
            const used = d.total - d.free;
            return (
              <button
                key={d.root}
                className="drive-card"
                title={d.label ? `${d.root} ${d.label}` : d.root}
                onClick={() => onDrive(d)}
                {...folderAttrs({ path: d.root, name: d.label ? `${d.root} ${d.label}` : d.root }, bytes(used))}
              >
                <div className="card-top">
                  <span className="letter">{d.root.length <= 3 ? d.root.slice(0, 2) : d.root}</span>
                  <span className="faint num">{pct(used, d.total)}</span>
                </div>
                <div className="muted card-label">{d.label || KIND[d.kind] || "Drive"}</div>
                <div className={`meter${d.total && used / d.total > 0.9 ? " warn" : ""}`} role="progressbar" aria-label={`${d.root} used space`} aria-valuenow={d.total ? Math.round((used / d.total) * 100) : 0} aria-valuemin={0} aria-valuemax={100}>
                  <i style={{ width: `${d.total ? (used / d.total) * 100 : 0}%` }} aria-hidden="true" />
                </div>
                <div className="num card-foot">
                  {bytes(used)} <span className="faint">of {bytes(d.total)}</span>
                </div>
              </button>
            );
          })}
        </div>
        <div>
          <Button label="Scan a folder…" variant="secondary" onClick={onPick} />
        </div>
        {error && <div className="error-line">{error}</div>}
      </div>
    </div>
  );
}
