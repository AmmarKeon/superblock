import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export type TipContent = { title: ReactNode; rows?: [ReactNode, ReactNode][] };
type TipState = (TipContent & { x: number; y: number }) | null;

/** One floating tooltip per chart. `show` on pointer move, `hide` on leave. */
export function useTip() {
  const [tip, setTip] = useState<TipState>(null);
  const show = useCallback((e: { clientX: number; clientY: number }, content: TipContent) => {
    setTip({ ...content, x: e.clientX, y: e.clientY });
  }, []);
  const hide = useCallback(() => setTip(null), []);
  const node = tip ? createPortal(<TipBox tip={tip} />, document.body) : null;
  return { show, hide, node };
}

function TipBox({ tip }: { tip: NonNullable<TipState> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: tip.x + 14, top: tip.y + 14 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = tip.x + 14 + w > window.innerWidth - 8 ? tip.x - w - 14 : tip.x + 14;
    const top = tip.y + 14 + h > window.innerHeight - 8 ? tip.y - h - 14 : tip.y + 14;
    setPos({ left, top });
  }, [tip.x, tip.y]);
  return (
    <div className="tip" ref={ref} style={pos} role="tooltip">
      <div className="t">{tip.title}</div>
      {tip.rows?.map(([k, v], i) => (
        <div className="r" key={i}>
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}

/** Width of an element, kept current with a ResizeObserver. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}
