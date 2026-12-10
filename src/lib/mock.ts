// Browser-only stand-in for the Rust side, so the UI runs with `npm run dev`.
// By default it serves made-up demo data (lib/demo.ts). Add ?fixture to the URL to use
// public/fixture.json from your own scan instead:
//   cargo run --release -p superblock-core --example bench -- C:\ --dump ../public/fixture.json
import type { CachedScan, Detail, Drive, DupePlanItem, DupeRule, DupeSetQuery, Growth, Progress, Query, SourceFile, SourceKind, SourceList, SourcePass, SourceStat, Summary, TopResult } from "./api";
import type { FoundUpdate } from "./updater";
import { targetKey } from "./ui";
import { DEMO_DRIVES, demoDetail, demoFiles, demoGrowth, demoSummary, demoTop } from "./demo";
import { demoDupes } from "./demo-dupes";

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

// Made-up download sources: each folder with files of its own "has" the same mix of sites.
const SITES: [string, SourceKind, number, string[]][] = [
  ["steamcontent.com", "site", 0.34, ["steamcdn-a.akamaihd.net"]],
  ["google.com", "site", 0.21, ["drive.google.com", "dl.google.com"]],
  ["github.com", "site", 0.14, ["github.com", "objects.githubusercontent.com"]],
  ["mozilla.org", "site", 0.06, ["download.mozilla.org"]],
  ["Safari", "app", 0.04, []],
];
const sourceRead = new Set<number>();
let sourcePass: SourcePass = "none";
let sourceCancel = false;
const sourceOwn = async (id: number) => (await demoDetail(id)).folder;
async function sourceList(within: number | undefined, limit: number): Promise<SourceList> {
  const f = await sourceOwn(within ?? 0);
  // Whole-scan pass: a few percent of the scan came from somewhere; on demand: a share of the folder's own files.
  const read = sourcePass === "done" || within == null ? sourcePass === "done" : sourceRead.has(within);
  const base = sourcePass === "done" ? f.size * 0.03 : read ? f.own_size * 0.4 : 0;
  const rows: SourceStat[] = base
    ? SITES.map(([domain, kind, share, hosts]) => ({ domain, kind, bytes: Math.round(base * share), files: Math.max(1, Math.round((base * share) / 90e6)), hosts, folders: sourcePass === "done" ? 6 : 1 }))
    : [];
  return {
    rows: rows.slice(0, limit),
    matched: rows.length,
    checked_files: base ? f.own_files : 0,
    unknown_files: base ? Math.round(f.own_files * 0.6) : 0,
    unknown_bytes: base ? Math.round(f.own_size * 0.5) : 0,
    folders_read: base ? (sourcePass === "done" ? 40 : 1) : 0,
    capped: false,
    pass: sourcePass,
  };
}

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
  folderFiles: async (id: number, limit = 200) => (useFixture ? { files: [], total_files: 0, total_bytes: 0 } : demoFiles(id, limit)),
  growth: async (): Promise<Growth | null> => {
    // Like the desktop app, Growth needs two scans of the current target.
    if (!current || (counts.get(current) ?? 0) < 2) return null;
    return demoGrowth();
  },
  sourcesForFolder: async (id: number): Promise<SourceList> => {
    sourceRead.add(id);
    return sourceList(id, 8);
  },
  startSourceScan: async () => {
    if (sourcePass === "running") throw new Error("Already finding download sources");
    sourcePass = "running";
    sourceCancel = false;
    const total = 400;
    for (let i = 1; i <= 10; i++) {
      if (!document.hidden) await new Promise((r) => setTimeout(r, 200));
      if (sourceCancel) break;
      emit("source-progress", { folders_done: (total * i) / 10, folders_total: total, files_checked: i * 9000, found: i * 700, elapsed_ms: i * 200, cancelled: false });
    }
    sourcePass = sourceCancel ? "cancelled" : "done";
    emit("source-done", { folders_done: total, folders_total: total, files_checked: 90000, found: 7000, elapsed_ms: 2000, cancelled: sourceCancel });
  },
  cancelSourceScan: async () => {
    sourceCancel = true;
  },
  clearSources: async () => {
    sourceCancel = true;
    sourceRead.clear();
    sourcePass = "none";
  },
  sources: async (within?: number, limit?: number): Promise<SourceList> => sourceList(within, limit ?? 500),
  sourceFiles: async (domain: string, _kind: SourceKind, within?: number, limit?: number): Promise<SourceFile[]> => {
    const site = SITES.find((s) => s[0] === domain);
    const list = await sourceList(within, 500);
    const stat = list.rows.find((r) => r.domain === domain);
    if (!site || !stat) return [];
    const n = Math.min(stat.files, limit ?? 500, 12);
    const exts = ["zip", "exe", "iso", "pdf", "msi", "dmg"];
    return Array.from({ length: n }, (_, i) => ({
      folder: within ?? 0,
      folder_path: "C:\\Users\\you\\Downloads",
      name: `${domain.split(".")[0]}-download-${i + 1}.${exts[i % exts.length]}`,
      size: Math.round((stat.bytes / n) * (1.4 - i / n)),
      mtime: Math.floor(Date.now() / 1000) - (i + 1) * 9 * 86400,
      host: site[3][i % Math.max(1, site[3].length)] ?? "",
      address: site[3].length ? `https://${site[3][0]}/file` : null,
    }));
  },
  sourceAddress: async (_folder: number, name: string): Promise<string | null> => `https://example.com/downloads/${name}`,
  dupeEstimate: (minSize: number) => demoDupes.estimate(minSize),
  dupeFind: (minSize: number) => demoDupes.find(minSize, emit),
  dupeCancel: () => demoDupes.cancel(),
  dupeOverview: () => demoDupes.overview(),
  dupeSets: (q: DupeSetQuery) => demoDupes.sets(q),
  dupeFolders: (limit: number) => demoDupes.folders(limit),
  dupeLinked: (limit: number) => demoDupes.linked(limit),
  dupePlan: (sets: number[], rule: DupeRule) => demoDupes.plan(sets, rule),
  dupeApply: (items: DupePlanItem[]) => demoDupes.apply(items),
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
    version: "1.1.0",
    notes:
      "What's new in Superblock 1.1:\n\n- Expandable folder & file view across every Folders ranking — inspect individual files inline and in the details panel, with right-click Open and Open file location everywhere folders and files appear\n- New Duplicates tab to find identical files and duplicate folders across all drives, with safe move to Recycle Bin / Trash\n- More settings and customization: light theme, Simple / Full / Custom view modes, per-tab widget toggles, download sources, and scrollable Settings\n- Faster scanning, file listing, and searching across the app",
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
