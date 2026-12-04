import { Sieve } from "@lucasmarkes/hairline/react";
import { Art } from "../components/Art";
import { Button } from "@astryxdesign/core/Button";
import { api, type Progress } from "../lib/api";
import { bytesParts, compact, duration, int } from "../lib/format";

export function Scanning({ root, progress }: { root: string; progress: Progress | null }) {
  const p = progress ?? { files: 0, dirs: 0, bytes: 0, denied: 0, current: "", elapsed_ms: 0 };
  const rate = p.elapsed_ms > 300 ? (p.files / p.elapsed_ms) * 1000 : 0;
  const [v, u] = bytesParts(p.bytes);
  return (
    <div className="center-stage">
      <div className="stage">
        <Art figure={Sieve} width={300} label="A sieve" plate="var(--bg)" />
        <div>
          <h1 className="scan-root" title={root}>
            {root}
          </h1>
          <div className="current-path" title={p.current}>
            {p.current || "Starting"}
          </div>
        </div>
        <div className="live">
          <div>
            <div className="value">
              {v}
              <span className="unit">{u}</span>
            </div>
            <div className="label">Found</div>
          </div>
          <div>
            <div className="value">{compact(p.files)}</div>
            <div className="label">Files</div>
          </div>
          <div>
            <div className="value">{compact(p.dirs)}</div>
            <div className="label">Folders</div>
          </div>
          <div>
            <div className="value">{compact(rate)}</div>
            <div className="label">Files / second</div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <Button label="Cancel" variant="secondary" onClick={() => api.cancel()} />
          <span className="faint num" style={{ fontSize: 13 }}>
            {duration(p.elapsed_ms)}
            {p.denied > 0 && ` · ${int(p.denied)} not readable`}
          </span>
        </div>
      </div>
    </div>
  );
}
