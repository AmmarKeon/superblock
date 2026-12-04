// Browser-only stand-in for the Rust side, so the UI runs with `npm run dev`.
// By default it serves made-up demo data (lib/demo.ts). Add ?fixture to the URL to use
// public/fixture.json from your own scan instead:
//   cargo run --release -p superblock-core --example bench -- C:\ --dump ../public/fixture.json
import type { CachedScan, Detail, Drive, Growth, Progress, Query, Summary, TopResult } from "./api";
import type { FoundUpdate } from "./updater";
import { targetKey } from "./ui";
import { DEMO_DRIVES, demoDetail, demoGrowth, demoSummary, demoTop } from "./demo";

type Fixture = { summary: Summary; top: TopResult; cold: TopResult; details: Detail[] };
const useFixture = typeof location !== "undefined" && new URLSearchParams(location.search).has("fixture");

let fixture: Promise<Fixture> | null = null;
const load = (): Promise<Fixture> =>
  (fixture ??= fetch("/fixture.json")
    .then((r) => r.json() as Promise<Fixture>)
    .then((f) => ({ ...f, summary: Object.assign({ roots: [f.summary.root], excluded: [], dormant_bytes: 0, dormant_folders: 0, used_ages: [0, 0, 0, 0, 0, 0], used_age_cat: [], used_total: 0, used_coverage: 1, used_sources: [], unopened_bytes: 0, unopened_folders: 0 }, f.summary) })));

const listeners: Record<string, ((p: unknown) => void)[]> = {};
export function mockListen(event: string, cb: (p: unknown) => void) {
  (listeners[event] ??= []).push(cb);
  return () => {
    listeners[event] = listeners[event].filter((c) => c !== cb);
  };
}
const emit = (event: string, payload?: unknown) => listeners[event]?.forEach((cb) => cb(payload));

let cancelled = false;
const summary = async (): Promise<Summary> => (useFixture ? (await load()).summary : demoSummary());

// Targets "scanned" since the page loaded, like the desktop app's session cache.
const scanned = new Map<string, CachedScan>();
// How many times each target was scanned: Growth needs two scans of the same target.
const counts = new Map<string, number>();
let current: string | null = null;
let busy = false;

export const mockApi = {
  drives: async (): Promise<Drive[]> => {
    if (!useFixture) return DEMO_DRIVES;
    const s = (await load()).summary;
    const total = s.disk_total ?? s.total * 1.3;
    return [{ root: s.root, label: "", fs: "NTFS", kind: "fixed", total, free: s.disk_free ?? total * 0.2 }];
  },
  scan: async (rawKey: string, _roots: string[], _exclude: string[]) => {
    const key = targetKey(rawKey);
    if (busy) throw new Error("A scan is already running");
    busy = true;
    const s = await summary();
    cancelled = false;
    const start = performance.now();
    const steps = 14;
    for (let i = 1; i <= steps; i++) {
      // Hidden pages throttle timers hard; skip the fake delay there.
      if (!document.hidden) await new Promise((r) => setTimeout(r, 120));
      if (cancelled) {
        busy = false;
        return emit("scan-cancelled");
      }
      const p: Progress = {
        files: Math.round((s.files * i) / steps),
        dirs: Math.round((s.dirs * i) / steps),
        bytes: (s.total * i) / steps,
        denied: Math.round((s.denied * i) / steps),
        current: "D:\\SteamLibrary\\steamapps\\common",
        elapsed_ms: Math.round(performance.now() - start),
      };
      emit("scan-progress", p);
    }
    try {
      scanned.set(key, { key, scanned_at: s.scanned_at, duration_ms: s.duration_ms, total: s.total });
      counts.set(key, (counts.get(key) ?? 0) + 1);
      current = key;
      emit("scan-done", s);
    } finally {
      busy = false;
    }
  },
  open: async (rawKey: string): Promise<Summary | null> => {
    const key = targetKey(rawKey);
    if (!scanned.has(key)) return null;
    current = key;
    return summary();
  },
  cached: async (): Promise<CachedScan[]> => [...scanned.values()],
  trash: async (_id: number): Promise<Summary> => {
    throw new Error("Moving to the trash only works in the desktop app");
  },
  cancel: async () => {
    cancelled = true;
  },
  summary,
  top: async (q: Query): Promise<TopResult> => {
    if (!useFixture) return demoTop(q);
    const f = await load();
    const base = q.sort === "cold" ? f.cold : f.top;
    const s = q.search?.toLowerCase();
    const rows = base.rows.filter((r) => !s || r.name.toLowerCase().includes(s)).slice(0, q.limit ?? 300);
    return { rows, matched: s ? rows.length : base.matched, matched_key_sum: base.matched_key_sum };
  },
  detail: async (id: number): Promise<Detail> => {
    if (!useFixture) return demoDetail(id);
    const f = await load();
    const d = f.details.find((x) => x.folder.id === id);
    if (d) return d;
    const row = [...f.top.rows, ...f.cold.rows].find((r) => r.id === id) ?? f.top.rows[0];
    return { folder: row, crumbs: [], children: [] };
  },
  growth: async (): Promise<Growth | null> => {
    // Like the desktop app, Growth needs two scans of the current target.
    if (!current || (counts.get(current) ?? 0) < 2) return null;
    return demoGrowth();
  },
};

// The updater. By default the demo is up to date. Add ?update=1 to the URL to see the
// "ready to install" banner, ?update=deb for the Linux .deb/.rpm Download banner,
// ?update=fail for a failed download, or ?update=offline for "Couldn't reach GitHub".
const updateMode = typeof location !== "undefined" ? new URLSearchParams(location.search).get("update") : null;

export async function mockFindUpdate(): Promise<FoundUpdate | null> {
  await new Promise((r) => setTimeout(r, 600));
  if (updateMode === "offline") throw new Error("error sending request: no network connection");
  if (!updateMode) return null;
  return {
    version: "1.2.0",
    notes:
      "Faster scans of network drives.\n\n- Duplicates: a new tab that finds files with the same size and name\n- Light theme\n- Fixes the Growth tab after a drive is renamed",
    downloadAndInstall: async (onProgress) => {
      const total = 9.4 * 1024 * 1024;
      for (let i = 1; i <= 20; i++) {
        await new Promise((r) => setTimeout(r, 120));
        if (updateMode === "fail" && i === 12) throw new Error("the signature doesn't match the download");
        onProgress((total * i) / 20, total);
      }
    },
  };
}

export const mockCanSelfUpdate = () => updateMode !== "deb";

/** The browser can't install anything: reload, like the app restarting. */
export const mockRelaunch = () => setTimeout(() => location.reload(), 800);
