import { useRef, type RefObject } from "react";
import gsap from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { useGSAP } from "@gsap/react";

/**
 * Motion for charts and numbers. The rules:
 * - Only entrances: a chart draws itself and a number counts up the first time a
 *   result is shown. Coming back to a tab shows it at rest, already drawn.
 * - Short and calm: under a second, decelerating, no bounce, transform and opacity only.
 * - Reduced motion shows everything at rest.
 */
gsap.registerPlugin(useGSAP, DrawSVGPlugin);

export { gsap };

export const EASE = "power3.out";

const reduceMq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
export const reduced = () => reduceMq?.matches ?? false;

/** Results that have already played their entrance this session. */
const seen = new Set<string>();

/** A short fingerprint of chart data, so a new scan plays again but a revisit doesn't. */
export function sig(...parts: (number | string | number[] | null | undefined)[]): string {
  let h = 0;
  const add = (v: number) => {
    h = (Math.imul(h, 31) + (Math.round(v) | 0)) | 0;
  };
  for (const p of parts) {
    if (p == null) continue;
    if (typeof p === "number") add(p);
    else if (typeof p === "string") for (let i = 0; i < p.length; i++) add(p.charCodeAt(i));
    else {
      add(p.length);
      for (const v of p) add(v % 2147483647);
    }
  }
  return (h >>> 0).toString(36);
}

/**
 * Plays a chart's entrance once, when it first has something drawn (`ready`).
 * `key` names the chart and its data; a key that already played is skipped.
 * The timeline is marked as seen only when it finishes, so React's dev double-mount
 * (which reverts the first run) still plays it.
 */
export function useReveal(
  scope: RefObject<Element | null>,
  key: string,
  ready: boolean,
  build: (tl: gsap.core.Timeline, q: (selector: string) => Element[]) => void,
) {
  useGSAP(
    () => {
      if (!ready || !scope.current || reduced() || seen.has(key)) return;
      const tl = gsap.timeline({ defaults: { ease: EASE }, onComplete: () => void seen.add(key) });
      build(tl, gsap.utils.selector(scope.current));
      if (!tl.getChildren().length) tl.kill();
    },
    { scope, dependencies: [ready] },
  );
}

/**
 * A number that counts up to `n` the first time it is shown, and moves to a new
 * value when `n` changes. `final` is the exact text to land on; `frame` formats the
 * numbers in between (with the same unit as the final text, so "GB" doesn't flip to "MB").
 */
export function Count({ n, final, frame, id }: { n: number; final: string; frame: (v: number) => string; id: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef<number | null>(null);
  useGSAP(
    () => {
      const el = ref.current;
      const key = `${id}:${n}`;
      const from = last.current;
      last.current = n;
      if (!el || reduced() || !Number.isFinite(n)) return;
      if (from === null && (seen.has(key) || n === 0)) return;
      if (from === n) return;
      const o = { v: from ?? 0 };
      let done = false;
      setText(el, frame(o.v));
      gsap.to(o, {
        v: n,
        duration: from === null ? 0.9 : 0.45,
        ease: EASE,
        onUpdate: () => setText(el, frame(o.v)),
        onComplete: () => {
          done = true;
          setText(el, final);
          seen.add(key);
        },
      });
      // Cut short (unmount, or React's dev double-mount): land on the exact value,
      // and let the next mount play it from the same start.
      return () => {
        if (done) return;
        setText(el, final);
        last.current = from;
      };
    },
    { dependencies: [n] },
  );
  return (
    <span ref={ref} className="count">
      {final}
    </span>
  );
}

/** Writes into React's own text node, so React keeps owning it. */
function setText(el: HTMLElement, s: string) {
  const t = el.firstChild;
  if (t && t.nodeType === Node.TEXT_NODE) t.nodeValue = s;
  else el.textContent = s;
}

const UNITS = ["B", "KB", "MB", "GB", "TB", "PB", "EB", "ZB"];

/** Frames for a byte count, held in the unit of the final text ("12.4" while heading for "48.1 GB"). */
export function byteFrames(unit: string): (v: number) => string {
  const i = Math.max(0, UNITS.indexOf(unit));
  return (v) => (i === 0 ? String(Math.round(v)) : (v / 1024 ** i).toFixed(1));
}
