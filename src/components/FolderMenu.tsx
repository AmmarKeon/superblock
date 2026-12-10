import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Button } from "@astryxdesign/core/Button";
import { Basket } from "@lucasmarkes/hairline/react";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { inTauri } from "../lib/api";
import { fileManager, isWindows, trashName } from "../lib/ui";
import { Art } from "./Art";

/** What a right-click landed on. Any element with data-path is a folder or file target. */
export type FolderTarget = { path: string; name: string; id?: number; size?: string; isFile?: boolean };

export function targetFrom(el: Element | null): FolderTarget | null {
  const hit = el?.closest<HTMLElement>("[data-path]");
  if (!hit) return null;
  const path = hit.dataset.path!;
  const id = hit.dataset.id ? Number(hit.dataset.id) : undefined;
  const name = hit.dataset.name ?? path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  const isFile = hit.dataset.kind === "file";
  return { path, name, id, size: hit.dataset.size, isFile };
}

/** Spread onto any element that represents a folder. */
export const folderAttrs = (f: { path: string; name?: string; id?: number }, size?: string) => ({
  "data-path": f.path,
  "data-name": f.name,
  "data-id": f.id,
  "data-size": size,
});

/** Spread onto any element that represents a file. */
export const fileAttrs = (f: { path: string; name: string }, size?: string) => ({
  "data-path": f.path,
  "data-name": f.name,
  "data-size": size,
  "data-kind": "file",
});

type Action = { label: string; run: () => void; danger?: boolean; hidden?: boolean; divider?: boolean };

export function FolderMenu({
  at,
  target,
  onClose,
  onRankInside,
  onSkip,
  onTrash,
}: {
  at: { x: number; y: number };
  target: FolderTarget;
  onClose: () => void;
  onRankInside: (t: FolderTarget) => void;
  onSkip: (t: FolderTarget) => void;
  onTrash: (t: FolderTarget) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);

  const copy = (text: string) => navigator.clipboard?.writeText(text).catch(() => {});
  const actions: Action[] = [
    { label: target.isFile ? "Open file" : "Open", run: () => void openPath(target.path).catch(() => {}), hidden: !inTauri },
    {
      label: target.isFile && isWindows ? "Open file location" : `Show in ${fileManager}`,
      run: () => void revealItemInDir(target.path).catch(() => {}),
      hidden: !inTauri,
    },
    { label: "Copy path", run: () => copy(target.path), divider: true },
    { label: "Copy name", run: () => copy(target.name) },
    { label: "Look inside this folder", run: () => onRankInside(target), hidden: target.id == null || target.isFile, divider: true },
    { label: "Skip in future scans", run: () => onSkip(target), hidden: target.isFile },
    { label: `Move to ${trashName}…`, run: () => onTrash(target), danger: true, hidden: target.id == null || target.isFile || !inTauri, divider: true },
  ];
  const visible = actions.filter((a) => !a.hidden);

  // Promote into the top layer (above open <dialog> modals) and keep on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      if (!el.matches(":popover-open")) el.showPopover?.();
    } catch {
      /* browsers without Popover API stay fixed-positioned */
    }
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setPos({
      x: Math.max(8, Math.min(at.x, window.innerWidth - w - 8)),
      y: Math.max(8, Math.min(at.y, window.innerHeight - h - 8)),
    });
    el.querySelector<HTMLButtonElement>("button")?.focus();
  }, [at]);

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e.type === "pointerdown" && ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [onClose]);

  const onKey = (e: React.KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") items[(i + 1) % items.length]?.focus();
    else if (e.key === "ArrowUp") items[(i - 1 + items.length) % items.length]?.focus();
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={ref}
      popover="manual"
      className="ctx-menu"
      role="menu"
      aria-label={target.name}
      style={{ left: pos.x, top: pos.y, transformOrigin: `${at.x - pos.x}px ${at.y - pos.y}px` }}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="ctx-head">
        <span className="ctx-name" title={target.name}>
          <bdi dir="auto">{target.name}</bdi>
        </span>
        {target.size && <span className="num faint">{target.size}</span>}
      </div>
      {visible.map((a, i) => (
        <div key={a.label}>
          {a.divider && i > 0 && <div className="ctx-sep" />}
          <button
            role="menuitem"
            className={`ctx-item${a.danger ? " danger" : ""}`}
            onClick={() => {
              onClose();
              a.run();
            }}
          >
            {a.label}
          </button>
        </div>
      ))}
    </div>
  );
}

export function TrashDialog({
  target,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  target: FolderTarget;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog isOpen onOpenChange={(o) => !o && !busy && onCancel()} width={460} purpose="required" aria-label={`Move ${target.name} to the ${trashName}`}>
      <div className="scan-dialog">
        <Art figure={Basket} width={130} label="A basket" plate="var(--raised)" />
        <h2 className="dialog-title">Move {target.name} to the {trashName}?</h2>
        <div className="mini-figs" style={{ gridTemplateColumns: "1fr" }}>
          <div>
            <div className="value">{target.size ?? "Unknown size"}</div>
            <div className="label path-line" title={target.path}>
              <bdi dir="auto">{target.path}</bdi>
            </div>
          </div>
        </div>
        <p className="panel-sub">The folder leaves every chart at once. It still uses drive space until you empty the {trashName}.</p>
        {error && <div className="error-line">{error}</div>}
        <div className="dialog-actions">
          <Button label="Cancel" variant="secondary" onClick={onCancel} isDisabled={busy} />
          <Button label={`Move to ${trashName}`} variant="destructive" onClick={onConfirm} isLoading={busy} />
        </div>
      </div>
    </Dialog>
  );
}
