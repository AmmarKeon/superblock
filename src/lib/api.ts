import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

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

/** True inside the desktop app; false in a plain browser (`npm run dev`). */
export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const tauriApi = {
  drives: () => invoke<Drive[]>("list_drives"),
  scan: (key: string, roots: string[], exclude: string[]) => invoke<void>("start_scan", { key, roots, exclude }),
  /** Show a target scanned earlier this session. Null if it needs a scan. */
  open: (key: string) => invoke<Summary | null>("open_scan", { key }),
  cached: () => invoke<CachedScan[]>("cached_scans"),
  trash: (id: number) => invoke<Summary>("trash_folder", { id }),
  cancel: () => invoke<void>("cancel_scan"),
  summary: () => invoke<Summary>("get_summary"),
  top: (query: Query) => invoke<TopResult>("top_folders", { query }),
  detail: (id: number) => invoke<Detail>("folder_detail", { id }),
  growth: () => invoke<Growth | null>("get_growth"),
  /** Download sources (off until the user turns them on in Settings). */
  sourcesForFolder: (id: number) => invoke<SourceList>("sources_for_folder", { id }),
  startSourceScan: () => invoke<void>("start_source_scan"),
  cancelSourceScan: () => invoke<void>("cancel_source_scan"),
  clearSources: () => invoke<void>("clear_sources"),
  sources: (within?: number, limit?: number) => invoke<SourceList>("sources", { within, limit }),
  sourceFiles: (domain: string, kind: SourceKind, within?: number, limit?: number) => invoke<SourceFile[]>("source_files", { domain, kind, within, limit }),
  sourceAddress: (folder: number, name: string) => invoke<string | null>("source_address", { folder, name }),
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
