import { useEffect, useRef } from "react";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Button } from "@astryxdesign/core/Button";
import { Hub, Loupe, Drawer } from "@lucasmarkes/hairline/react";
import { open } from "@tauri-apps/plugin-dialog";
import type { Drive } from "../lib/api";
import { inTauri } from "../lib/api";
import { ago, bytes, duration, int, pct } from "../lib/format";
import { usePref } from "../lib/prefs";
import { isWindows } from "../lib/ui";
import { XIcon, PlusIcon } from "../lib/icons";
import { Art } from "./Art";

export type ScanTarget = { key: string; roots: string[]; title: string };
export type LastScan = { at: number; ms: number; files: number; total: number };

/** Exclusions are saved per target, so "All drives" and "C:" each remember their own. */
const lower = (key: string) => (isWindows ? key.toLowerCase() : key);
export const excludeKey = (key: string) => `exclude:${lower(key)}`;
export const lastScanKey = (key: string) => `last-scan:${lower(key)}`;

export function ScanDialog({
  target,
  drives,
  onClose,
  onConfirm,
}: {
  target: ScanTarget;
  drives: Drive[];
  onClose: () => void;
  onConfirm: (roots: string[], exclude: string[]) => void;
}) {
  // Focus Scan, not Cancel, so Enter starts the scan.
  const scanRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const t = setTimeout(() => scanRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, []);
  const [exclude, setExclude] = usePref<string[]>(excludeKey(target.key), []);
  const [last] = usePref<LastScan | null>(lastScanKey(target.key), null);
  const ds = drives.filter((d) => target.roots.includes(d.root));
  const total = ds.reduce((a, d) => a + d.total, 0);
  const free = ds.reduce((a, d) => a + d.free, 0);
  const multi = target.roots.length > 1;

  const addFolder = async () => {
    if (!inTauri) return;
    const dir = await open({ directory: true, multiple: true, defaultPath: target.roots[0], title: "Folders to skip" });
    const picked = Array.isArray(dir) ? dir : typeof dir === "string" ? [dir] : [];
    if (picked.length) setExclude((prev) => [...new Set([...prev, ...picked])]);
  };

  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={520} purpose="form" aria-label={`Scan ${target.title}`}>
      <form
        className="scan-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(target.roots, exclude);
        }}
      >
        <Art figure={multi ? Hub : Loupe} width={150} label={multi ? "Connected nodes" : "A magnifying glass"} plate="var(--raised)" />
        <h2 className="dialog-title">{target.title}</h2>

        {ds.length > 0 && (
          <div className="mini-figs">
            <div>
              <div className="value">{bytes(total - free)}</div>
              <div className="label">used, {pct(total - free, total)}</div>
            </div>
            <div>
              <div className="value">{bytes(free)}</div>
              <div className="label">free</div>
            </div>
            <div>
              <div className="value">{last ? duration(last.ms) : "–"}</div>
              <div className="label">{last ? `last scan, ${ago(last.at)}` : "never scanned"}</div>
            </div>
          </div>
        )}
        {multi && (
          <div className="drive-chips">
            {ds.map((d) => (
              <span key={d.root} className="num">
                {d.root} <span className="faint">{bytes(d.total - d.free)}</span>
              </span>
            ))}
          </div>
        )}

        <div>
          <h3 className="sub-h">
            Skip these folders <span className="num faint">{int(exclude.length)}</span>
          </h3>
          <p className="panel-sub" style={{ marginBottom: 8 }}>Changes save automatically, even if you press Cancel.</p>
          {exclude.length === 0 ? (
            <div className="exclude-empty">
              <Art figure={Drawer} width={64} play={false} label="An empty drawer" plate="var(--raised)" />
              <span className="muted">Nothing skipped</span>
            </div>
          ) : (
            <ul className="exclude-list">
              {exclude.map((p) => (
                <li key={p}>
                  <span className="path" title={p}>
                    <bdi>{p}</bdi>
                  </span>
                  <button type="button" className="icon-btn" aria-label={`Stop skipping ${p}`} onClick={() => setExclude((prev) => prev.filter((x) => x !== p))}>
                    <XIcon size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {inTauri && (
            <button type="button" className="link-btn add-exclude" onClick={addFolder}>
              <PlusIcon size={14} /> Add folders to skip
            </button>
          )}
        </div>

        <div className="dialog-actions">
          <Button label="Cancel" variant="secondary" type="button" onClick={onClose} />
          <Button ref={scanRef} label="Scan" variant="primary" type="submit" />
        </div>
      </form>
    </Dialog>
  );
}
