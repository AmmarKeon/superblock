import { useMemo, useRef, useState } from "react";
import { bytes, compact, date, int, pct, pctOf } from "../lib/format";
import { CATS, NEUTRAL, SEQ } from "../lib/palette";
import { useTip, useWidth } from "./tip";
import { pickKey } from "./HBars";
import { sig, useReveal } from "../lib/motion";

/** Clean tick values for a 0..max axis. */
function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(v);
  return out;
}

/** Byte ticks on binary multiples so labels read "50 GB", not "53.7 GB". */
function byteTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const unit = 1024 ** Math.max(0, Math.floor(Math.log(max) / Math.log(1024)));
  return ticks(max / unit, count).map((t) => t * unit);
}

/** DrawSVG leaves its dash pattern behind; drop it so a resized line is never cut short. */
function undraw(this: { targets(): unknown[] }) {
  for (const t of this.targets() as SVGElement[]) {
    t.style.removeProperty("stroke-dasharray");
    t.style.removeProperty("stroke-dashoffset");
  }
}

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });

// ───────────────────────────── Write timeline ─────────────────────────────

export function Timeline({ months, span, onPick }: { months: number[]; span: number; onPick?: (monthsAgo: number) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { show, hide, node } = useTip();
  const [hover, setHover] = useState<number | null>(null);
  const data = useMemo(() => {
    const now = new Date();
    return months
      .slice(0, span)
      .map((v, i) => ({ v, d: new Date(now.getFullYear(), now.getMonth() - i, 1) }))
      .reverse();
  }, [months, span]);

  const h = 220;
  const pad = { l: 56, r: 8, t: 12, b: 26 };
  const max = Math.max(1, ...data.map((d) => d.v));
  const yt = byteTicks(max);
  const top = yt[yt.length - 1] || max;
  const iw = Math.max(0, width - pad.l - pad.r);
  const slot = iw / Math.max(1, data.length);
  const bw = Math.min(24, Math.max(1, slot - 2));
  const y = (v: number) => pad.t + (h - pad.t - pad.b) * (1 - v / top);
  const svg = useRef<SVGSVGElement>(null);
  useReveal(svg, `timeline:${span}:${sig(months)}`, width > 0, (tl, q) => {
    tl.from(q(".tl-bar"), { scaleY: 0, transformOrigin: "50% 100%", duration: 0.5, stagger: { amount: 0.35 }, clearProps: "transform" });
  });

  return (
    <div className="chart" ref={ref} style={{ minHeight: h }} onPointerLeave={() => (hide(), setHover(null))}>
      {width > 0 && (
        <svg ref={svg} width={width} height={h} role="img" aria-label="Size by month last modified">
          {yt.map((t) => (
            <g key={t}>
              <line className="grid-line" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
                {t === 0 ? "0" : bytes(t, 2)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = pad.l + i * slot + (slot - bw) / 2;
            const top = y(d.v);
            const bh = Math.max(0, h - pad.b - top);
            const r = Math.min(4, bw / 2, bh);
            return (
              <g key={i}>
                {bh > 0 && (
                  <path
                    className="tl-bar"
                    d={`M${x},${h - pad.b} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${h - pad.b} Z`}
                    fill={SEQ}
                    opacity={hover === null || hover === i ? 1 : 0.45}
                  />
                )}
                <rect
                  x={pad.l + i * slot}
                  y={pad.t}
                  width={slot}
                  height={h - pad.t - pad.b}
                  fill="transparent"
                  {...(onPick && d.v > 0
                    ? { className: "pickable", role: "button", tabIndex: 0, "aria-label": `${MONTH.format(d.d)}: ${bytes(d.v)}. Show in Folders`, onClick: () => onPick(data.length - 1 - i), onKeyDown: pickKey(() => onPick(data.length - 1 - i)) }
                    : {})}
                  onPointerMove={(e) => {
                    setHover(i);
                    show(e, { title: MONTH.format(d.d), rows: [["Last modified", bytes(d.v)]] });
                  }}
                />
              </g>
            );
          })}
          {data.map((d, i) =>
            d.d.getMonth() === 0 && (data.length <= 60 || d.d.getFullYear() % 2 === 0) ? (
              <text key={`y${i}`} x={pad.l + i * slot + slot / 2} y={h - 8} textAnchor="middle">
                {d.d.getFullYear()}
              </text>
            ) : null,
          )}
        </svg>
      )}
      {node}
    </div>
  );
}

// ───────────────────────────── Pareto / Lorenz ─────────────────────────────

export function Pareto({ points, marks }: { points: [number, number][]; marks: number[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { show, hide, node } = useTip();
  const [hover, setHover] = useState<[number, number] | null>(null);
  const h = 240;
  const pad = { l: 40, r: 16, t: 12, b: 28 };
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = h - pad.t - pad.b;
  // log x from 0.01 % to 100 %
  const x = (p: number) => pad.l + ((Math.log10(Math.max(p, 0.01)) + 2) / 4) * iw;
  const y = (p: number) => pad.t + ih * (1 - p / 100);
  const pts = points.filter((p) => p[0] >= 0.01);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  const area = pts.length ? `${line}L${x(100)},${y(0)}L${x(pts[0][0])},${y(0)}Z` : "";
  const svg = useRef<SVGSVGElement>(null);
  useReveal(svg, `pareto:${sig(marks)}`, width > 0 && pts.length > 1, (tl, q) => {
    tl.from(q(".draw"), { drawSVG: "0%", duration: 0.9, ease: "power2.out", onComplete: undraw })
      .from(q(".area"), { opacity: 0, duration: 0.6, clearProps: "opacity" }, 0.2)
      .from(q(".mark"), { opacity: 0, y: 4, duration: 0.3, stagger: 0.1, clearProps: "opacity,transform" }, 0.55);
  });

  return (
    <div
      className="chart"
      ref={ref}
      style={{ minHeight: h }}
      onPointerLeave={() => (hide(), setHover(null))}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const px = e.clientX - rect.left;
        let best = pts[0];
        for (const p of pts) if (Math.abs(x(p[0]) - px) < Math.abs(x(best[0]) - px)) best = p;
        if (!best) return;
        setHover(best);
        show(e, {
          title: `Top ${pctOf(best[0])} of folders`,
          rows: [["hold", `${best[1].toFixed(1)}% of the space`]],
        });
      }}
    >
      {width > 0 && (
        <svg ref={svg} width={width} height={h} role="img" aria-label="Share of space held by the largest folders">
          {[0, 25, 50, 75, 100].map((t) => (
            <g key={t}>
              <line className="grid-line" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
                {t}%
              </text>
            </g>
          ))}
          {[0.01, 0.1, 1, 10, 100].map((t) => (
            <text key={t} x={x(t)} y={h - 8} textAnchor="middle">
              {t}%
            </text>
          ))}
          <path className="area" d={area} fill={SEQ} opacity={0.1} />
          <path className="draw" d={line} fill="none" stroke={SEQ} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {[50, 80].map((target, i) => {
            const mx = x(marks[i === 0 ? 0 : 1]);
            return (
              <g key={target} className="mark">
                <line x1={mx} x2={mx} y1={y(target)} y2={y(0)} stroke={NEUTRAL.guide} strokeWidth={1} />
                <circle cx={mx} cy={y(target)} r={4} fill={SEQ} stroke="var(--surface)" strokeWidth={2} />
                <text x={mx + 8} y={y(target) + 14} style={{ fill: "var(--ink-2)" }}>
                  {target}% of bytes
                </text>
              </g>
            );
          })}
          {hover && <circle cx={x(hover[0])} cy={y(hover[1])} r={5} fill={SEQ} stroke="var(--surface)" strokeWidth={2} />}
        </svg>
      )}
      {node}
    </div>
  );
}

// ───────────────────────────── Extension scatter ─────────────────────────────

type Ext = { ext: string; cat: number; bytes: number; count: number };

export function ExtScatter({ exts, onPick }: { exts: Ext[]; onPick?: (cat: number) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { show, hide, node } = useTip();
  const [hover, setHover] = useState<string | null>(null);
  const h = 340;
  const pad = { l: 60, r: 16, t: 12, b: 30 };
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = h - pad.t - pad.b;
  const pts = exts.filter((e) => e.bytes > 0 && e.count > 0);

  // A scatter can only separate three hues (all-pairs CVD rule): the three largest
  // categories keep their colour, everything else is grey.
  const catBytes = new Map<number, number>();
  for (const e of pts) catBytes.set(e.cat, (catBytes.get(e.cat) ?? 0) + e.bytes);
  const colored = [...catBytes.entries()].filter(([c]) => c !== 8).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c);
  const colorOf = (c: number) => (colored.includes(c) ? CATS[c].color : NEUTRAL.other);

  const lx = { min: 0, max: Math.ceil(Math.log10(Math.max(10, ...pts.map((p) => p.count)))) };
  const ly = {
    min: Math.floor(Math.log10(Math.max(1, Math.min(...pts.map((p) => p.bytes))))),
    max: Math.ceil(Math.log10(Math.max(10, ...pts.map((p) => p.bytes)))),
  };
  const x = (v: number) => pad.l + ((Math.log10(v) - lx.min) / (lx.max - lx.min || 1)) * iw;
  const y = (v: number) => pad.t + ih * (1 - (Math.log10(v) - ly.min) / (ly.max - ly.min || 1));
  const clipId = "scatter-clip";
  const svg = useRef<SVGSVGElement>(null);
  useReveal(svg, `scatter:${sig(pts.map((p) => p.bytes))}`, width > 0 && pts.length > 0, (tl, q) => {
    tl.from(q(".dot"), { opacity: 0, scale: 0.4, transformOrigin: "50% 50%", duration: 0.4, stagger: { amount: 0.4 }, clearProps: "opacity,transform" })
      .from(q(".dot-label"), { opacity: 0, duration: 0.3, clearProps: "opacity" }, "-=0.2");
  });

  // Lines of equal average file size: bytes = count × avg.
  const guides = [1024, 1024 ** 2, 1024 ** 3].filter((avg) => {
    const yAtMin = Math.log10(avg);
    return yAtMin < ly.max;
  });

  return (
    <div className="chart" ref={ref} style={{ minHeight: pts.length ? h : undefined }} onPointerLeave={() => (hide(), setHover(null))}>
      {pts.length === 0 && <div className="empty">No files with sizes to plot.</div>}
      {width > 0 && pts.length > 0 && (
        <svg ref={svg} width={width} height={h} role="img" aria-label="File extensions by count and total size">
          <defs>
            <clipPath id={clipId}>
              <rect x={pad.l} y={pad.t} width={iw} height={ih} />
            </clipPath>
          </defs>
          {/* Round binary sizes (1 KB, 10 KB, … 1 GB, 10 GB) so labels never read "931.3 GB". */}
          {(() => {
            const all: number[] = [];
            for (let u = 0; u <= 5; u++) for (const m of [1, 10, 100]) all.push(1024 ** u * m);
            const inRange = all.filter((v) => Math.log10(v) >= ly.min && Math.log10(v) <= ly.max);
            const step = Math.max(1, Math.ceil(inRange.length / 6));
            return inRange.filter((_, i) => i % step === 0);
          })().map((v) => (
            <g key={`y${v}`}>
              <line className="grid-line" x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} />
              <text x={pad.l - 8} y={y(v) + 4} textAnchor="end">
                {bytes(v)}
              </text>
            </g>
          ))}
          {Array.from({ length: lx.max - lx.min + 1 }, (_, i) => lx.min + i).map((e) => (
            <text key={`x${e}`} x={x(10 ** e)} y={h - 10} textAnchor="middle">
              {compact(10 ** e)}
            </text>
          ))}
          <g clipPath={`url(#${clipId})`}>
            {guides.map((avg) => (
              <g key={avg}>
                <line
                  x1={x(1)}
                  y1={y(avg)}
                  x2={x(10 ** lx.max)}
                  y2={y(avg * 10 ** lx.max)}
                  stroke={NEUTRAL.axis}
                  strokeWidth={1}
                />
              </g>
            ))}
          </g>
          {guides.map((avg) => {
            // label where the guide leaves the top or right edge
            const cTop = 10 ** ly.max / avg;
            const atTop = cTop <= 10 ** lx.max;
            const gx = atTop ? x(cTop) : x(10 ** lx.max);
            const gy = atTop ? y(10 ** ly.max) : y(avg * 10 ** lx.max);
            return (
              <text key={avg} x={gx - 4} y={gy + 14} textAnchor="end">
                {bytes(avg)} avg
              </text>
            );
          })}
          {pts.map((p) => (
            <circle
              key={p.ext}
              className="dot"
              cx={x(p.count)}
              cy={y(p.bytes)}
              r={hover === p.ext ? 7 : 5}
              fill={colorOf(p.cat)}
              stroke="var(--surface)"
              strokeWidth={2}
              opacity={hover && hover !== p.ext ? 0.5 : 1}
              pointerEvents="none"
            />
          ))}
          {/* Invisible 12px hit targets on top, so small dots are easy to hover. */}
          {pts.map((p) => (
            <circle
              key={`hit${p.ext}`}
              cx={x(p.count)}
              cy={y(p.bytes)}
              r={12}
              fill="transparent"
              {...(onPick
                ? { className: "pickable", role: "button", tabIndex: 0, "aria-label": `${p.ext ? `.${p.ext}` : "No extension"}: show ${CATS[p.cat].name} in Folders`, onClick: () => onPick(p.cat), onKeyDown: pickKey(() => onPick(p.cat)) }
                : {})}
              onPointerMove={(e) => {
                setHover(p.ext);
                show(e, {
                  title: p.ext ? `.${p.ext}` : "No extension",
                  rows: [
                    ["Category", CATS[p.cat].name],
                    ["Total", bytes(p.bytes)],
                    ["Files", int(p.count)],
                    ["Average", bytes(p.bytes / p.count)],
                  ],
                });
              }}
            />
          ))}
          {pts.slice(0, 8).map((p) => (
            <text key={`l${p.ext}`} className="dot-label" x={x(p.count) + 9} y={y(p.bytes) + 4} style={{ fill: "var(--ink-2)" }}>
              {p.ext ? `.${p.ext}` : "none"}
            </text>
          ))}
        </svg>
      )}
      <div className="legend">
        {colored.map((c) => (
          <span key={c}>
            <i className="swatch" style={{ background: CATS[c].color }} />
            {CATS[c].name}
          </span>
        ))}
        <span>
          <i className="swatch" style={{ background: NEUTRAL.other }} />
          Everything else
        </span>
        <span className="faint">x: file count · y: total size · both log scale</span>
      </div>
      {node}
    </div>
  );
}

// ───────────────────────────── Age × category heatmap ─────────────────────────────

export function Heatmap({
  rows,
  cols,
  values,
  onPick,
}: {
  rows: { name: string; color: string }[];
  cols: { name: string; short: string }[];
  values: number[][]; // [col][row]
  /** Makes non-empty cells buttons. Called with the row and column index. */
  onPick?: (row: number, col: number) => void;
}) {
  const { show, hide, node } = useTip();
  const grid = useRef<HTMLDivElement>(null);
  useReveal(grid, `heatmap:${sig(values.flat())}`, true, (tl, q) => {
    tl.from(q(".hm-cell"), { opacity: 0, duration: 0.35, stagger: { amount: 0.45, grid: "auto", from: "start" }, clearProps: "opacity" });
  });
  const max = Math.max(1, ...values.flat());
  const total = values.flat().reduce((a, b) => a + b, 0);
  const shade = (v: number) => {
    if (v <= 0) return { bg: NEUTRAL.heatEmpty, fg: "var(--ink-3)" };
    const t = Math.sqrt(v / max); // sqrt: small cells still show, empty-ish ones stay dark
    const mix = Math.round(12 + t * 88);
    return { bg: `color-mix(in oklab, ${NEUTRAL.heatFull} ${mix}%, ${NEUTRAL.heatEmpty})`, fg: t > 0.62 ? NEUTRAL.heatInkFull : "var(--ink)" };
  };
  return (
    <div
      ref={grid}
      style={{ display: "grid", gridTemplateColumns: `minmax(120px, 160px) repeat(${cols.length}, 1fr)`, gap: 2 }}
      onPointerLeave={hide}
    >
      <div />
      {cols.map((c) => (
        <div key={c.name} style={{ fontSize: 12, color: "var(--ink-3)", textAlign: "center", paddingBottom: 6 }}>
          {c.short}
        </div>
      ))}
      {rows.map((r, ri) => (
        <div key={r.name} style={{ display: "contents" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, paddingRight: 8 }}>
            <i className="swatch" style={{ background: r.color }} />
            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
          </div>
          {cols.map((c, ci) => {
            const v = values[ci]?.[ri] ?? 0;
            const s = shade(v);
            const pick = onPick && v > 0 ? () => onPick(ri, ci) : undefined;
            return (
              <div
                key={c.name}
                className={pick ? "num hm-cell pickable" : "num hm-cell"}
                {...(pick
                  ? { role: "button", tabIndex: 0, "aria-label": `${r.name}, last modified ${c.name.toLowerCase()}: ${bytes(v)}. Show in Folders`, onClick: pick, onKeyDown: pickKey(pick) }
                  : {})}
                style={{
                  background: s.bg,
                  color: s.fg,
                  borderRadius: 4,
                  height: 34,
                  display: "grid",
                  placeItems: "center",
                  fontSize: 12,
                }}
                onPointerMove={(e) =>
                  show(e, {
                    title: `${r.name}, ${c.name.toLowerCase()}`,
                    rows: [
                      ["Size", bytes(v)],
                      ["Share of scan", pct(v, total)],
                    ],
                  })
                }
              >
                {v / total >= 0.01 ? bytes(v, 2) : ""}
              </div>
            );
          })}
        </div>
      ))}
      {node}
    </div>
  );
}

// ───────────────────────────── Size over scans ─────────────────────────────

export function HistoryLine({ history }: { history: { at: number; total: number }[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { show, hide, node } = useTip();
  const h = 200;
  const pad = { l: 64, r: 16, t: 14, b: 26 };
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = h - pad.t - pad.b;
  const minV = Math.min(...history.map((p) => p.total));
  const maxV = Math.max(...history.map((p) => p.total));
  const spread = Math.max(maxV - minV, maxV * 0.02, 1);
  const lo = Math.max(0, minV - spread * 0.25);
  const hi = maxV + spread * 0.25;
  const t0 = history[0]?.at ?? 0;
  const t1 = history[history.length - 1]?.at ?? 1;
  const x = (t: number) => pad.l + (t1 === t0 ? iw / 2 : ((t - t0) / (t1 - t0)) * iw);
  const y = (v: number) => pad.t + ih * (1 - (v - lo) / (hi - lo));
  const path = history.map((p, i) => `${i ? "L" : "M"}${x(p.at)},${y(p.total)}`).join("");
  const yt = [lo, (lo + hi) / 2, hi];
  const svg = useRef<SVGSVGElement>(null);
  useReveal(svg, `history:${sig(history.map((p) => p.total))}`, width > 0 && history.length > 0, (tl, q) => {
    tl.from(q(".draw"), { drawSVG: "0%", duration: 0.8, ease: "power2.out", onComplete: undraw })
      .from(q(".dot"), { opacity: 0, duration: 0.3, stagger: { amount: 0.3 }, clearProps: "opacity" }, 0.2);
  });
  return (
    <div className="chart" ref={ref} style={{ minHeight: h }} onPointerLeave={hide}>
      {width > 0 && (
        <svg ref={svg} width={width} height={h} role="img" aria-label="Scanned size over time">
          {yt.map((t) => (
            <g key={t}>
              <line className="grid-line" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
                {bytes(t)}
              </text>
            </g>
          ))}
          <path className="draw" d={path} fill="none" stroke={SEQ} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {history.map((p) => (
            <circle key={`dot${p.at}`} className="dot" cx={x(p.at)} cy={y(p.total)} r={4} fill={SEQ} stroke="var(--surface)" strokeWidth={2} pointerEvents="none" />
          ))}
          {history.map((p, i) => (
            <circle
              key={`hit${i}-${p.at}`}
              cx={x(p.at)}
              cy={y(p.total)}
              r={12}
              fill="transparent"
              onPointerMove={(e) =>
                show(e, {
                  title: date(p.at),
                  rows: [
                    ["Scanned", bytes(p.total)],
                    ...(i > 0 ? [["Change", `${p.total >= history[i - 1].total ? "+" : "−"}${bytes(Math.abs(p.total - history[i - 1].total))}`] as [string, string]] : []),
                  ],
                })
              }
            />
          ))}
          <text x={pad.l} y={h - 8}>
            {date(t0)}
          </text>
          <text x={width - pad.r} y={h - 8} textAnchor="end">
            {date(t1)}
          </text>
        </svg>
      )}
      {node}
    </div>
  );
}
