const UNITS = ["B", "KB", "MB", "GB", "TB", "PB", "EB", "ZB"];

/** 1536 → "1.5 KB". Three significant digits, binary multiples (what Explorer shows). */
export function bytes(n: number, digits = 3): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), UNITS.length - 1);
  const v = n / 1024 ** i;
  // At most one decimal, never exponent notation: 47.8 GB, 233.4 GB, 9 GB.
  void digits;
  const s = i === 0 ? String(Math.round(v)) : trim(v.toFixed(1));
  return `${s} ${UNITS[i]}`;
}

function trim(s: string): string {
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

/** Splits bytes() into number and unit, so the unit can be set smaller. */
export function bytesParts(n: number, digits = 3): [string, string] {
  const [v, u] = bytes(n, digits).split(" ");
  return [v, u];
}

export function signedBytes(n: number): string {
  if (n === 0) return "0 B";
  return `${n >= 0 ? "+" : "−"}${bytes(Math.abs(n))}`;
}

const nf = new Intl.NumberFormat("en-US");
export const int = (n: number) => nf.format(Math.round(n));

const cf = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
export const compact = (n: number) => (n < 10_000 ? int(n) : cf.format(n));

/** "1 folder" vs "3 folders": every count in the UI goes through this, never a hardcoded plural. */
export const plural = (n: number, one: string, many?: string) => `${int(n)} ${n === 1 ? one : (many ?? `${one}s`)}`;

export function pct(part: number, whole: number, digits = 1): string {
  if (!whole) return "0%";
  const v = (part / whole) * 100;
  if (v > 0 && v < 0.1) return "<0.1%";
  return `${trim(v.toFixed(v >= 10 ? 0 : Math.min(1, digits)))}%`;
}

export function duration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

/** Unix seconds → "3 days ago". */
export function ago(unix: number): string {
  if (!unix) return "never";
  let v = Date.now() / 1000 - unix;
  if (v < 45) return "just now";
  const steps: [number, string][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [30.44, "day"],
    [12, "month"],
    [Infinity, "year"],
  ];
  for (const [size, name] of steps) {
    if (v < size) {
      const r = Math.max(1, Math.floor(v));
      return `${r} ${name}${r === 1 ? "" : "s"} ago`;
    }
    v /= size;
  }
  return "";
}

export function date(unix: number): string {
  return new Date(unix * 1000).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

/** A value that is already a percentage → "0.6%", "<0.1%", "12%". One decimal at most. */
export function pctOf(v: number): string {
  if (!Number.isFinite(v)) return "–";
  if (v > 0 && v < 0.1) return "<0.1%";
  return `${trim(v.toFixed(v >= 10 ? 0 : 1))}%`;
}
