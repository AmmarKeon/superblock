import type { ReactNode } from "react";
import { useTip, type TipContent } from "./tip";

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
};

/** Ranked horizontal bars, one baseline, value at the tip column. */
export function HBars({ items, max }: { items: HBar[]; max?: number }) {
  const { show, hide, node } = useTip();
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="hbars" onPointerLeave={hide}>
      {items.map((it) => (
        <div
          className="hbar"
          key={it.key}
          {...it.attrs}
          title={typeof it.tip.title === "string" ? it.tip.title : undefined}
          onPointerMove={(e) => show(e, it.tip)}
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
