import { useRef } from "react";
import { useTip, type TipContent } from "./tip";
import { sig, useReveal } from "../lib/motion";
import { pickKey } from "./HBars";

export type Seg = { value: number; color: string; tip: TipContent; pick?: { label: string; run: () => void } };

/**
 * One whole split into parts, with a 2px surface gap between parts.
 * With `reveal` (a name for this bar), it wipes in from the left the first time its data is shown.
 */
export function SegBar({ segs, height = 12, total, reveal }: { segs: Seg[]; height?: number; total?: number; reveal?: string }) {
  const { show, hide, node } = useTip();
  const bar = useRef<HTMLDivElement>(null);
  const sum = total ?? segs.reduce((a, s) => a + s.value, 0);
  useReveal(bar, `segbar:${reveal}:${sig(segs.map((s) => s.value))}`, !!reveal && sum > 0, (tl) => {
    tl.fromTo(bar.current, { clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.9, clearProps: "clipPath" });
  });
  if (!sum) return <div className="segbar" style={{ height }} />;
  return (
    <>
      <div className="segbar" ref={bar} style={{ height }} onPointerLeave={hide}>
        {segs
          .filter((s) => s.value / sum > 0.0015)
          .map((s, i) => (
            <span
              key={i}
              className={s.pick ? "pickable" : undefined}
              style={{ flexGrow: s.value, flexBasis: 0, background: s.color }}
              onPointerMove={(e) => show(e, s.tip)}
              {...(s.pick ? { role: "button", tabIndex: 0, "aria-label": s.pick.label, onClick: s.pick.run, onKeyDown: pickKey(s.pick.run) } : {})}
            />
          ))}
      </div>
      {node}
    </>
  );
}
