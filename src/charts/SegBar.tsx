import { useTip, type TipContent } from "./tip";
import { pickKey } from "./HBars";

export type Seg = { value: number; color: string; tip: TipContent; pick?: { label: string; run: () => void } };

/** One whole split into parts, with a 2px surface gap between parts. */
export function SegBar({ segs, height = 12, total }: { segs: Seg[]; height?: number; total?: number }) {
  const { show, hide, node } = useTip();
  const sum = total ?? segs.reduce((a, s) => a + s.value, 0);
  if (!sum) return <div className="segbar" style={{ height }} />;
  return (
    <>
      <div className="segbar" style={{ height }} onPointerLeave={hide}>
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
