import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { readPref } from "./prefs";

export type Drive = { root: string; label: string; fs: string; kind: string; total: number; free: number };

export type Progress = { files: number; dirs: number; bytes: number; denied: number; current: string; elapsed_ms: number };

/** Where one scan root's last-opened times come from and how far to trust them. */
export type UsedSource = {
  root: string;
  kind: "reliable" | "partial" | "unavailable";
  /** Share of files (0..1) with a recorded last-opened time. */
  coverage: number;
  reason: string;
};

export type Summary = {
  root: string;
  roots: string[];
  excluded: string[];
  dormant_bytes: number;
  dormant_folders: number;
  scanned_at: number;
  duration_ms: number;
  total: number;
  files: number;
  dirs: number;
  denied: number;
  cloud_bytes: number;
  cloud_files: number;
  disk_total: number | null;
  disk_free: number | null;
  cats: number[];
  cat_files: number[];
  ages: number[];
  age_cat: number[][];
  exts: { ext: string; cat: number; bytes: number; count: number }[];
  ext_count: number;
  months: number[];
  months_older: number;
  depth: { bytes: number; folders: number }[];
  pareto: [number, number][];
  pareto_marks: [number, number, number, number];
  empty_folders: number;
  hotspots: number;
  /** Bytes by last-opened bucket, from drives whose last-opened times can be trusted. */
  used_ages: number[];
  used_age_cat: number[][];
  used_total: number;
  used_coverage: number;
  used_sources: UsedSource[];
  unopened_bytes: number;
  unopened_folders: number;
};

export type FolderRow = {
  id: number;
  name: string;
  path: string;
  depth: number;
  size: number;
  own_size: number;
  own_files: number;
  files: number;
  dirs: number;
  newest: number;
  denied: boolean;
  age: number[];
  cat: number[];
  used_age: number[];
  newest_used: number;
  children: number;
  key: number;
};

export type Mode = "hotspot" | "total" | "own";
export type Sort = "size" | "cold" | "dormant" | "cat" | "files" | "notopened" | "unopened";
export type Query = {
  mode: Mode;
  sort: Sort;
  cat?: number;
  min_depth?: number;
  max_depth?: number;
  search?: string;
  within?: number;
  limit?: number;
};
export type TopResult = { rows: FolderRow[]; matched: number; matched_key_sum: number };
export type Detail = { folder: FolderRow; crumbs: { id: number; name: string }[]; children: FolderRow[] };
export type FileItem = { name: string; path: string; size: number; mtime: number; cat: number; cloud: boolean };
export type FolderFiles = { files: FileItem[]; total_files: number; total_bytes: number };

export type GrowthRow = { path: string; before: number; after: number; delta: number };
export type Growth = {
  prev_at: number | null;
  prev_total: number;
  total: number;
  grew: number;
  shrank: number;
  new_folders: number;
  gone_folders: number;
  rows: GrowthRow[];
  history: { at: number; total: number; files: number; dirs: number }[];
};

export type SourceKind = "site" | "app" | "zone";
export type SourcePass = "none" | "running" | "done" | "cancelled";
/** One download source: a site's registrable domain, a downloading app, or a Windows zone. */
export type SourceStat = { domain: string; kind: SourceKind; bytes: number; files: number; hosts: string[]; folders: number };
export type SourceList = {
  rows: SourceStat[];
  matched: number;
  checked_files: number;
  unknown_files: number;
  unknown_bytes: number;
  folders_read: number;
  capped: boolean;
  pass: SourcePass;
};
export type SourceFile = { folder: number; folder_path: string; name: string; size: number; mtime: number; host: string; address: string | null };
export type SourceProgress = {
  folders_done: number;
  folders_total: number;
  files_checked: number;
  found: number;
  elapsed_ms: number;
  cancelled: boolean;
};

/** A target scanned since the app started; opening it again needs no rescan. */
export type CachedScan = { key: string; scanned_at: number; duration_ms: number; total: number };

/** The smallest file a scan remembers by name, so the Duplicates tab can compare it (Settings > Duplicates). */
export const DUPE_MIN_KEY = "dupes-min";
export const DEFAULT_DUPE_MIN = 1 << 20;
export const DUPE_MIN_SIZES = [64 << 10, 1 << 20, 10 << 20, 100 << 20] as const;

/** What a duplicate search at some minimum size would read. */
export type DupeEstimate = { files: number; bytes: number; seconds: number; cloud_skipped: number; index_min: number; min_size: number };
export type DupeProgress = {
  /** 0 preparing, 1 first and last 64 KB, 2 whole files, 3 finishing. */
  phase: number;
  bytes_done: number;
  bytes_total: number;
  files_done: number;
  files_total: number;
  sets: number;
  current: string;
  elapsed_ms: number;
};
export type DupeTotals = {
  files: number;
  sets: number;
  bytes: number;
  reclaimable: number;
  linked: number;
  linked_bytes: number;
  folders: number;
  folder_reclaimable: number;
};
export type DupeOverview = {
  partial: boolean;
  min_size: number;
  totals: DupeTotals;
  by_cat: { cat: number; files: number; reclaimable: number }[];
  drives: { root: string; files: number; extra: number }[];
  matrix: number[][];
  unreadable: number;
  cloud_skipped: number;
  bytes_read: number;
  roots: string[];
};
export type DupeLoc = {
  node: number;
  name: string;
  folder: string;
  path: string;
  root: number;
  size: number;
  mtime: number;
  /** Other names or clones that share this copy's space. */
  also: number;
  also_kind: "link" | "clone" | null;
};
export type DupeSet = { id: number; name: string; size: number; copies: number; reclaimable: number; cat: number; drives: number[]; locs: DupeLoc[] };
export type DupeSets = { rows: DupeSet[]; matched: number; matched_reclaimable: number };
export type DupeSetQuery = { search?: string; cat?: number; drive?: number; min_size?: number; limit?: number };
export type DupeFolder = { id: number; name: string; size: number; files: number; reclaimable: number; copies: { node: number; path: string; root: number }[] };
export type DupeLinked = { name: string; size: number; locs: DupeLoc[] };
export type DupeRule =
  | { kind: "newest" }
  | { kind: "oldest" }
  | { kind: "shortest" }
  | { kind: "drive"; root: number }
  | { kind: "manual"; keep: Record<number, number> };
export type DupePlanItem = { set: number; keep: number; moves: number[] };
export type DupePlan = { rows: { item: DupePlanItem; name: string; size: number; keep: DupeLoc; moves: DupeLoc[] }[]; files: number; bytes: number; undecided: number };
export type DupeApply = {
  report: { moved_files: number; moved_bytes: number; skipped: { path: string; reason: string }[] };
  summary: Summary;
  overview: DupeOverview;
};

/** True inside the desktop app; false in a plain browser (`npm run dev`). */
export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const tauriApi = {
  drives: () => invoke<Drive[]>("list_drives"),
  scan: (key: string, roots: string[], exclude: string[]) =>
    invoke<void>("start_scan", { key, roots, exclude, indexMin: readPref<number>(DUPE_MIN_KEY, DEFAULT_DUPE_MIN) }),
  /** Show a target scanned earlier this session. Null if it needs a scan. */
  open: (key: string) => invoke<Summary | null>("open_scan", { key }),
  cached: () => invoke<CachedScan[]>("cached_scans"),
  trash: (id: number) => invoke<Summary>("trash_folder", { id }),
  cancel: () => invoke<void>("cancel_scan"),
  summary: () => invoke<Summary>("get_summary"),
  top: (query: Query) => invoke<TopResult>("top_folders", { query }),
  detail: (id: number) => invoke<Detail>("folder_detail", { id }),
  folderFiles: (id: number, limit?: number) => invoke<FolderFiles>("folder_files", { id, limit }),
  growth: () => invoke<Growth | null>("get_growth"),
  /** Download sources (off until the user turns them on in Settings). */
  sourcesForFolder: (id: number) => invoke<SourceList>("sources_for_folder", { id }),
  startSourceScan: () => invoke<void>("start_source_scan"),
  cancelSourceScan: () => invoke<void>("cancel_source_scan"),
  clearSources: () => invoke<void>("clear_sources"),
  sources: (within?: number, limit?: number) => invoke<SourceList>("sources", { within, limit }),
  sourceFiles: (domain: string, kind: SourceKind, within?: number, limit?: number) => invoke<SourceFile[]>("source_files", { domain, kind, within, limit }),
  sourceAddress: (folder: number, name: string) => invoke<string | null>("source_address", { folder, name }),
  // Duplicates: the one feature that reads file contents, only when asked.
  dupeEstimate: (minSize: number) => invoke<DupeEstimate>("duplicate_estimate", { minSize }),
  dupeFind: (minSize: number) => invoke<void>("find_duplicates", { minSize }),
  dupeCancel: () => invoke<void>("cancel_duplicates"),
  dupeOverview: () => invoke<DupeOverview | null>("duplicates_overview"),
  dupeSets: (query: DupeSetQuery) => invoke<DupeSets>("duplicate_sets", { query }),
  dupeFolders: (limit: number) => invoke<DupeFolder[]>("duplicate_folders", { limit }),
  dupeLinked: (limit: number) => invoke<DupeLinked[]>("duplicate_linked", { limit }),
  dupePlan: (sets: number[], rule: DupeRule) => invoke<DupePlan>("duplicate_plan", { sets, rule }),
  dupeApply: (items: DupePlanItem[]) => invoke<DupeApply>("duplicate_apply", { items }),
};

// The browser demo (lib/mock.ts, lib/demo.ts) loads on demand, so it never ships in the desktop app's startup code.
const mock = () => import("./mock");
const mockApi = Object.fromEntries(
  Object.keys(tauriApi).map((k) => [k, (...args: unknown[]) => mock().then((m) => (m.mockApi as Record<string, (...a: unknown[]) => unknown>)[k](...args))]),
) as typeof tauriApi;

export const api: typeof tauriApi = inTauri ? tauriApi : mockApi;

export function onScan(handlers: {
  progress: (p: Progress) => void;
  done: (s: Summary) => void;
  cancelled: () => void;
}): () => void {
  if (!inTauri) {
    const offs = mock().then(({ mockListen }) => [
      mockListen("scan-progress", (p) => handlers.progress(p as Progress)),
      mockListen("scan-done", (s) => handlers.done(s as Summary)),
      mockListen("scan-cancelled", () => handlers.cancelled()),
    ]);
    return () => void offs.then((list) => list.forEach((o) => o()));
  }
  const subs: Promise<UnlistenFn>[] = [
    listen<Progress>("scan-progress", (e) => handlers.progress(e.payload)),
    listen<Summary>("scan-done", (e) => handlers.done(e.payload)),
    listen("scan-cancelled", () => handlers.cancelled()),
  ];
  return () => subs.forEach((p) => p.then((u) => u()));
}

/** Progress and the end of the whole-scan download-source pass. */
export function onSourcePass(handlers: { progress: (p: SourceProgress) => void; done: (p: SourceProgress) => void }): () => void {
  if (!inTauri) {
    const offs = mock().then(({ mockListen }) => [
      mockListen("source-progress", (p) => handlers.progress(p as SourceProgress)),
      mockListen("source-done", (p) => handlers.done(p as SourceProgress)),
    ]);
    return () => void offs.then((list) => list.forEach((o) => o()));
  }
  const subs: Promise<UnlistenFn>[] = [
    listen<SourceProgress>("source-progress", (e) => handlers.progress(e.payload)),
    listen<SourceProgress>("source-done", (e) => handlers.done(e.payload)),
  ];
  return () => subs.forEach((p) => p.then((u) => u()));
}

/** Events of a duplicate search. `done` also arrives after a cancel, with `partial` set. */
export function onDupes(handlers: { progress: (p: DupeProgress) => void; done: (o: DupeOverview) => void; failed: (message: string) => void }): () => void {
  if (!inTauri) {
    const offs = mock().then(({ mockListen }) => [
      mockListen("dupes-progress", (p) => handlers.progress(p as DupeProgress)),
      mockListen("dupes-done", (o) => handlers.done(o as DupeOverview)),
      mockListen("dupes-failed", (m) => handlers.failed(String(m))),
    ]);
    return () => void offs.then((list) => list.forEach((o) => o()));
  }
  const subs: Promise<UnlistenFn>[] = [
    listen<DupeProgress>("dupes-progress", (e) => handlers.progress(e.payload)),
    listen<DupeOverview>("dupes-done", (e) => handlers.done(e.payload)),
    listen<string>("dupes-failed", (e) => handlers.failed(e.payload)),
  ];
  return () => subs.forEach((p) => p.then((u) => u()));
}
