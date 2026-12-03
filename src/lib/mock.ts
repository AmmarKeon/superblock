// Browser-only stand-in for the Rust side, so the UI can be worked on with `npm run dev`.
// It serves `public/fixture.json`, written by:
//   cargo run --release --example bench -- C:\ --dump ../public/fixture.json
import type { Detail, Drive, Growth, Progress, Query, Summary, TopResult } from "./api";

type Fixture = { summary: Summary; top: TopResult; cold: TopResult; details: Detail[] };

let fixture: Promise<Fixture> | null = null;
const load = (): Promise<Fixture> =>
  (fixture ??= fetch("/fixture.json")
    .then((r) => r.json() as Promise<Fixture>)
    .then((f) => ({ ...f, summary: Object.assign({ roots: [f.summary.root], excluded: [], dormant_bytes: 0, dormant_folders: 0 }, f.summary) })));

const listeners: Record<string, ((p: unknown) => void)[]> = {};
export function mockListen(event: string, cb: (p: unknown) => void) {
  (listeners[event] ??= []).push(cb);
  return () => {
    listeners[event] = listeners[event].filter((c) => c !== cb);
  };
}
const emit = (event: string, payload?: unknown) => listeners[event]?.forEach((cb) => cb(payload));

let cancelled = false;

export const mockApi = {
  drives: async (): Promise<Drive[]> => {
    const f = await load();
    const total = f.summary.disk_total ?? f.summary.total * 1.3;
    return [
      { root: "C:\\", label: "", fs: "NTFS", kind: "fixed", total, free: f.summary.disk_free ?? total * 0.2 },
      { root: "D:\\", label: "Games", fs: "NTFS", kind: "fixed", total: 2e12, free: 3.1e11 },
    ];
  },
  scan: async (_roots: string[], _exclude: string[]) => {
    const f = await load();
    cancelled = false;
    const start = performance.now();
    const steps = 14;
    for (let i = 1; i <= steps; i++) {
      // Hidden pages throttle timers hard; skip the fake delay there.
      if (!document.hidden) await new Promise((r) => setTimeout(r, 120));
      if (cancelled) return emit("scan-cancelled");
      const p: Progress = {
        files: Math.round((f.summary.files * i) / steps),
        dirs: Math.round((f.summary.dirs * i) / steps),
        bytes: (f.summary.total * i) / steps,
        denied: Math.round((f.summary.denied * i) / steps),
        current: f.top.rows[i % f.top.rows.length]?.path ?? "",
        elapsed_ms: Math.round(performance.now() - start),
      };
      emit("scan-progress", p);
    }
    emit("scan-done", f.summary);
  },
  cancel: async () => {
    cancelled = true;
  },
  summary: async () => (await load()).summary,
  trash: async (_id: number): Promise<Summary> => {
    throw new Error("Moving to the trash only works in the desktop app");
  },
  top: async (q: Query): Promise<TopResult> => {
    const f = await load();
    const base = q.sort === "cold" ? f.cold : f.top;
    const s = q.search?.toLowerCase();
    const rows = base.rows.filter((r) => !s || r.name.toLowerCase().includes(s)).slice(0, q.limit ?? 300);
    return { rows, matched: s ? rows.length : base.matched, matched_key_sum: base.matched_key_sum };
  },
  detail: async (id: number): Promise<Detail> => {
    const f = await load();
    const d = f.details.find((x) => x.folder.id === id);
    if (d) return d;
    const row = [...f.top.rows, ...f.cold.rows].find((r) => r.id === id) ?? f.top.rows[0];
    return { folder: row, crumbs: [], children: [] };
  },
  growth: async (): Promise<Growth> => {
    const f = await load();
    const day = 86_400;
    const now = f.summary.scanned_at;
    const rows = f.top.rows.slice(0, 24).map((r, i) => {
      const delta = Math.round(r.size * (((i * 37) % 11) - 4) * 0.02);
      return { path: r.path, before: r.size - delta, after: r.size, delta };
    });
    rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    const grew = rows.filter((r) => r.delta > 0).reduce((a, r) => a + r.delta, 0);
    const shrank = -rows.filter((r) => r.delta < 0).reduce((a, r) => a + r.delta, 0);
    const history = [40, 31, 22, 14, 6, 0].map((d, i) => ({
      at: now - d * day,
      total: f.summary.total - (grew - shrank) * (1 - i / 5) + Math.sin(i) * 2e9,
      files: f.summary.files,
      dirs: f.summary.dirs,
    }));
    return {
      prev_at: now - 6 * day,
      prev_total: f.summary.total - (grew - shrank),
      total: f.summary.total,
      grew,
      shrank,
      new_folders: 42,
      gone_folders: 17,
      rows,
      history,
    };
  },
};
