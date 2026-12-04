import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { useTip, type TipContent } from "./tip";
import { sig, useReveal } from "../lib/motion";

export type HBar = {
  key: string;
  label: ReactNode;
  value: number;
  color: string;
  display: ReactNode;
  tip: TipContent;
  swatch?: boolean;
  /** Extra attributes for the row, e.g. folder data for the right-click menu. */
  attrs?: Record<string, string | number | undefined>;
  /** Makes the row a button, e.g. "Show Video in Folders". */
  pick?: { label: string; run: () => void };
};

/** Enter or Space on a row that acts like a button. */
export const pickKey = (run: () => void) => (e: KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    run();
  }
};

/** Ranked horizontal bars, one baseline, value at the tip column. */
export function HBars({ items, max }: { items: HBar[]; max?: number }) {
  const { show, hide, node } = useTip();
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  const box = useRef<HTMLDivElement>(null);
  useReveal(box, `hbars:${sig(items.map((i) => i.key).join("|"), items.map((i) => i.value))}`, items.length > 0, (tl, q) => {
    tl.from(q(".bar"), { scaleX: 0, transformOrigin: "0% 50%", duration: 0.55, stagger: 0.03, clearProps: "transform" });
  });
  return (
    <div className="hbars" ref={box} onPointerLeave={hide}>
      {items.map((it) => (
        <div
          className={`hbar${it.pick ? " pickable" : ""}`}
          key={it.key}
          {...it.attrs}
          title={it.pick ? it.pick.label : typeof it.tip.title === "string" ? it.tip.title : undefined}
          onPointerMove={(e) => show(e, it.tip)}
          {...(it.pick
            ? { role: "button", tabIndex: 0, "aria-label": it.pick.label, onClick: it.pick.run, onKeyDown: pickKey(it.pick.run) }
            : {})}
        >
          <div className="name">
            {it.swatch !== false && <i className="swatch" style={{ background: it.color }} aria-hidden="true" />}
            <span>{it.label}</span>
          </div>
          <div className="track">
            <div
              className="bar"
              style={{ width: `${Math.max(0.4, (it.value / top) * 100)}%`, background: it.color }}
            />
          </div>
          <div className="val">{it.display}</div>
        </div>
      ))}
      {node}
    </div>
  );
}

/** Placeholder rows shaped like HBars while data loads. */
export function SkelBars({ n }: { n: number }) {
  return (
    <div className="hbars" aria-busy="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="skel" style={{ height: 14, width: `${92 - i * 9}%` }} />
      ))}
    </div>
  );
}
