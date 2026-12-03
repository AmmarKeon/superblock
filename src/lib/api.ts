import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { mockApi, mockListen } from "./mock";

export type Drive = { root: string; label: string; fs: string; kind: string; total: number; free: number };

export type Progress = { files: number; dirs: number; bytes: number; denied: number; current: string; elapsed_ms: number };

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
  children: number;
  key: number;
};

export type Mode = "hotspot" | "total" | "own";
export type Sort = "size" | "cold" | "dormant" | "cat" | "files";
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

/** True inside the desktop app; false in a plain browser (`npm run dev`). */
export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const tauriApi = {
  drives: () => invoke<Drive[]>("list_drives"),
  scan: (roots: string[], exclude: string[]) => invoke<void>("start_scan", { roots, exclude }),
  trash: (id: number) => invoke<Summary>("trash_folder", { id }),
  cancel: () => invoke<void>("cancel_scan"),
  summary: () => invoke<Summary>("get_summary"),
  top: (query: Query) => invoke<TopResult>("top_folders", { query }),
  detail: (id: number) => invoke<Detail>("folder_detail", { id }),
  growth: () => invoke<Growth | null>("get_growth"),
};

export const api: typeof tauriApi = inTauri ? tauriApi : mockApi;

export function onScan(handlers: {
  progress: (p: Progress) => void;
  done: (s: Summary) => void;
  cancelled: () => void;
}): () => void {
  if (!inTauri) {
    const offs = [
      mockListen("scan-progress", (p) => handlers.progress(p as Progress)),
      mockListen("scan-done", (s) => handlers.done(s as Summary)),
      mockListen("scan-cancelled", () => handlers.cancelled()),
    ];
    return () => offs.forEach((o) => o());
  }
  const subs: Promise<UnlistenFn>[] = [
    listen<Progress>("scan-progress", (e) => handlers.progress(e.payload)),
    listen<Summary>("scan-done", (e) => handlers.done(e.payload)),
    listen("scan-cancelled", () => handlers.cancelled()),
  ];
  return () => subs.forEach((p) => p.then((u) => u()));
}
