// Made-up duplicate sets for the browser demo. Same shapes as the desktop app's commands.
// Nothing here comes from a real computer. Add ?dupes to the URL to open the tab with a finished search.
import type {
  DupeApply,
  DupeEstimate,
  DupeFolder,
  DupeLinked,
  DupeLoc,
  DupeOverview,
  DupePlan,
  DupePlanItem,
  DupeProgress,
  DupeRule,
  DupeSet,
  DupeSetQuery,
  DupeSets,
  DupeTotals,
} from "./api";
import { DEMO_DRIVES, demoSummary } from "./demo";

const MB = 1024 ** 2;
const DAY = 86_400;
const now = Math.floor(Date.now() / 1000) - 120;
const roots = DEMO_DRIVES.map((d) => d.root);

// [name, size in MB, category, copies as [drive index, folder, days since modified]]
type Seed = [string, number, number, [number, string, number][]];
const SEEDS: Seed[] = [
  ["Wedding 2022 final.mp4", 4200, 0, [[2, "Media\\Video\\Wedding", 900], [4, "Backup\\Media\\Video\\Wedding", 900], [3, "Work\\Archive\\Wedding", 880]]],
  ["Lightroom Catalog.lrcat", 1850, 8, [[2, "Media\\Photos", 20], [4, "Backup\\Media\\Photos", 21]]],
  ["ubuntu-24.04-desktop-amd64.iso", 5900, 3, [[0, "Users\\me\\Downloads", 300], [1, "Downloads", 410], [2, "Media\\Installers", 410], [3, "Work\\Downloads", 300], [4, "Backup\\Downloads", 300]]],
  ["VSCodeUserSetup-x64.exe", 98, 1, [[0, "Users\\me\\Downloads", 120], [1, "Downloads", 120], [3, "Work\\Downloads", 119], [4, "Backup\\Downloads", 118], [2, "Media\\Installers", 120]]],
  ["IMG_4021.CR3", 31, 2, [[2, "Media\\Photos\\2021\\Italy", 1500], [4, "Backup\\Media\\Photos\\2021\\Italy", 1500], [3, "Work\\Client shoots\\Italy", 1490]]],
  ["IMG_4022.CR3", 29, 2, [[2, "Media\\Photos\\2021\\Italy", 1500], [4, "Backup\\Media\\Photos\\2021\\Italy", 1500]]],
  ["IMG_4023.CR3", 33, 2, [[2, "Media\\Photos\\2021\\Italy", 1500], [4, "Backup\\Media\\Photos\\2021\\Italy", 1500]]],
  ["project-final-v3.psd", 612, 2, [[3, "Work\\Design\\Brand", 200], [3, "Work\\Design\\Brand\\old", 410], [4, "Backup\\Work\\Design", 200]]],
  ["Elden Ring (steam backup).zip", 38200, 3, [[1, "Backups", 160], [4, "Backup\\Games", 160]]],
  ["podcast-ep-114.wav", 740, 4, [[2, "Media\\Audio\\Podcast", 400], [3, "Work\\Audio", 400]]],
  ["thesis-draft.pdf", 12, 5, [[3, "Work\\Docs", 80], [0, "Users\\me\\Documents", 80], [4, "Backup\\Docs", 81], [4, "Backup\\Docs\\old", 140]]],
  ["node_modules-cache.tar.gz", 420, 3, [[3, "Work\\app\\.cache", 40], [3, "Work\\app-copy\\.cache", 40]]],
  ["crashdump.dmp", 256, 7, [[0, "Windows\\Minidump", 55], [0, "Users\\me\\AppData\\Local\\CrashDumps", 55]]],
  ["holiday-reel.mov", 2300, 0, [[2, "Media\\Video\\Holiday", 700], [4, "Backup\\Media\\Video\\Holiday", 700]]],
  ["movie-night.mkv", 7400, 0, [[2, "Media\\Movies", 1200], [4, "Backup\\Media\\Movies", 1200], [1, "Temp", 1190]]],
  ["samples-pack-vol2.zip", 880, 3, [[2, "Media\\Audio\\Packs", 900], [3, "Work\\Audio\\Packs", 900], [4, "Backup\\Audio", 900]]],
];

// Generated filler so the lists have some length: invoices and photo bursts across drives.
function filler(): Seed[] {
  const out: Seed[] = [];
  const names = ["invoice-", "scan-", "export-", "render-", "clip-", "setup-", "dataset-", "archive-"];
  const cats = [5, 5, 8, 0, 0, 1, 6, 3];
  for (let i = 0; i < 36; i++) {
    const k = i % names.length;
    const size = [8, 14, 26, 55, 120, 310, 90, 640][k] * (1 + (i % 5) * 0.4);
    const a = i % 5;
    const b = (i + 2) % 5;
    out.push([`${names[k]}${2018 + (i % 8)}-${100 + i}.${["pdf", "pdf", "tif", "mp4", "mov", "exe", "csv", "zip"][k]}`, Math.round(size), cats[k], [[a, `Archive\\${2018 + (i % 8)}`, 200 + i * 31], [b, `Backup\\${names[k].replace("-", "")}`, 200 + i * 31]]]);
  }
  return out;
}

function loc(name: string, size: number, d: [number, string, number], node: number): DupeLoc {
  const root = roots[d[0]];
  const folder = `${root}${d[1]}`;
  return { node, name, folder, path: `${folder}\\${name}`, root: d[0], size, mtime: now - d[2] * DAY, also: 0, also_kind: null };
}

type State = { sets: DupeSet[]; folders: DupeFolder[]; linked: DupeLinked[]; partial: boolean; minSize: number; found: boolean };
let node = 1000;
const build = (seeds: Seed[]): DupeSet[] =>
  seeds
    .map(([name, mb, cat, copies], i) => {
      const size = mb * MB;
      const locs = copies.map((c) => loc(name, size, c, node++));
      // One copy of the wedding video is also reachable by a second name, to show "shares space".
      if (i === 0) {
        locs[0].also = 1;
        locs[0].also_kind = "link";
      }
      return { id: 0, name, size, copies: locs.length, reclaimable: size * (locs.length - 1), cat, drives: [...new Set(locs.map((l) => l.root))].sort(), locs };
    })
    .sort((a, b) => b.reclaimable - a.reclaimable)
    .map((s, i) => ({ ...s, id: i }));

const state: State = { sets: [], folders: [], linked: [], partial: false, minSize: 1 << 20, found: false };

function demoFolders(): DupeFolder[] {
  const mk = (id: number, name: string, mb: number, files: number, copies: [number, string][]): DupeFolder => ({
    id,
    name,
    size: mb * MB,
    files,
    reclaimable: mb * MB * (copies.length - 1),
    copies: copies.map(([d, p], i) => ({ node: 5000 + id * 10 + i, path: `${roots[d]}${p}`, root: d })),
  });
  return [
    mk(0, "Photos", 186_400, 5_210, [[2, "Media\\Photos"], [4, "Backup\\Media\\Photos"]]),
    mk(1, "Wedding", 12_800, 214, [[2, "Media\\Video\\Wedding"], [4, "Backup\\Media\\Video\\Wedding"], [3, "Work\\Archive\\Wedding"]]),
    mk(2, "Packs", 41_200, 96, [[2, "Media\\Audio\\Packs"], [4, "Backup\\Audio\\Packs"]]),
  ];
}

function seedState(minSize = 1 << 20) {
  state.sets = build([...SEEDS, ...filler()].filter((s) => s[1] * MB >= minSize));
  state.folders = demoFolders();
  state.linked = [
    {
      name: "shared-assets.pak",
      size: 3200 * MB,
      locs: [
        { ...loc("shared-assets.pak", 3200 * MB, [1, "SteamLibrary\\common\\A", 90], 9001), also: 1, also_kind: "link" },
        { ...loc("shared-assets-link.pak", 3200 * MB, [1, "SteamLibrary\\common\\B", 90], 9002) },
      ],
    },
  ];
  state.partial = false;
  state.minSize = minSize;
  state.found = true;
}
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("dupes")) seedState();

function totals(): DupeTotals {
  let files = 0, bytes = 0, reclaimable = 0;
  for (const s of state.sets) {
    files += s.copies;
    bytes += s.size * s.copies;
    reclaimable += s.reclaimable;
  }
  return {
    files,
    sets: state.sets.length,
    bytes,
    reclaimable,
    linked: state.linked.length,
    linked_bytes: state.linked.reduce((a, l) => a + l.size, 0),
    folders: state.folders.length,
    folder_reclaimable: state.folders.reduce((a, f) => a + f.reclaimable, 0),
  };
}

function overview(): DupeOverview {
  const k = roots.length;
  const by_cat = Array.from({ length: 9 }, (_, cat) => ({ cat, files: 0, reclaimable: 0 }));
  const drives = roots.map((root) => ({ root, files: 0, extra: 0 }));
  const matrix = Array.from({ length: k }, () => Array(k).fill(0));
  for (const s of state.sets) {
    by_cat[s.cat].files += s.copies;
    by_cat[s.cat].reclaimable += s.reclaimable;
    const count = Array(k).fill(0);
    for (const l of s.locs) count[l.root]++;
    let first = true;
    for (let i = 0; i < k; i++) {
      if (!count[i]) continue;
      if (count[i] > 1) matrix[i][i] += (count[i] - 1) * s.size;
      for (let j = i + 1; j < k; j++) if (count[j]) {
        matrix[i][j] += s.size;
        matrix[j][i] += s.size;
      }
      const extra = first ? count[i] - 1 : count[i];
      first = false;
      drives[i].files += extra;
      drives[i].extra += extra * s.size;
    }
  }
  return { partial: state.partial, min_size: state.minSize, totals: totals(), by_cat, drives, matrix, unreadable: 2, cloud_skipped: 14, bytes_read: 91 * 1024 ** 3, roots };
}

const candidates = (minSize: number) => [...SEEDS, ...filler()].filter((s) => s[1] * MB >= minSize);

let cancelled = false;
let running = false;

export const demoDupes = {
  estimate: async (minSize: number): Promise<DupeEstimate> => {
    const c = candidates(Math.max(minSize, 64 << 10));
    const files = c.reduce((a, s) => a + s[3].length, 0) + Math.round(c.length * 0.4);
    const bytesAll = c.reduce((a, s) => a + s[1] * MB * s[3].length, 0) * 1.3;
    return { files, bytes: bytesAll, seconds: Math.round(bytesAll / (700 * MB)), cloud_skipped: 14, index_min: 64 << 10, min_size: minSize };
  },
  find: async (minSize: number, emit: (event: string, payload?: unknown) => void) => {
    if (running) throw new Error("Already finding duplicates");
    running = true;
    cancelled = false;
    const est = await demoDupes.estimate(minSize);
    const steps = 16;
    const start = performance.now();
    for (let i = 1; i <= steps; i++) {
      if (!document.hidden) await new Promise((r) => setTimeout(r, 140));
      if (cancelled) break;
      const f = i / steps;
      const p: DupeProgress = {
        phase: f < 0.25 ? 1 : 2,
        bytes_done: est.bytes * f * 0.7,
        bytes_total: est.bytes * 0.7,
        files_done: Math.round(est.files * f),
        files_total: est.files,
        sets: Math.round(f * 51),
        current: `${roots[2]}Media\\Video\\Holiday\\holiday-reel.mov`,
        elapsed_ms: Math.round(performance.now() - start),
      };
      emit("dupes-progress", p);
    }
    seedState(minSize);
    if (cancelled) {
      state.sets = state.sets.slice(0, Math.ceil(state.sets.length / 2)).map((s, i) => ({ ...s, id: i }));
      state.folders = state.folders.slice(0, 1);
      state.partial = true;
    }
    running = false;
    emit("dupes-done", overview());
  },
  cancel: async () => {
    cancelled = true;
  },
  overview: async (): Promise<DupeOverview | null> => (state.found ? overview() : null),
  sets: async (q: DupeSetQuery): Promise<DupeSets> => {
    const s = q.search?.toLowerCase();
    const all = state.sets.filter(
      (x) => x.size >= (q.min_size ?? 0) && (q.cat == null || x.cat === q.cat) && (q.drive == null || x.drives.includes(q.drive)) && (!s || x.locs.some((l) => l.name.toLowerCase().includes(s))),
    );
    return { rows: all.slice(0, q.limit ?? 200), matched: all.length, matched_reclaimable: all.reduce((a, x) => a + x.reclaimable, 0) };
  },
  folders: async (limit: number): Promise<DupeFolder[]> => state.folders.slice(0, limit),
  linked: async (limit: number): Promise<DupeLinked[]> => state.linked.slice(0, limit),
  plan: async (setIds: number[], rule: DupeRule): Promise<DupePlan> => {
    const rows: DupePlan["rows"] = [];
    let files = 0, bytes = 0, undecided = 0;
    for (const id of setIds) {
      const s = state.sets.find((x) => x.id === id);
      if (!s) continue;
      const idx = s.locs.map((_, i) => i);
      const newest = (a: number[]) => a.reduce((b, i) => (s.locs[i].mtime > s.locs[b].mtime ? i : b), a[0]);
      let keep: number | undefined;
      if (rule.kind === "newest") keep = newest(idx);
      else if (rule.kind === "oldest") keep = idx.reduce((b, i) => (s.locs[i].mtime < s.locs[b].mtime ? i : b), 0);
      else if (rule.kind === "shortest") keep = idx.reduce((b, i) => (s.locs[i].path.length < s.locs[b].path.length ? i : b), 0);
      else if (rule.kind === "drive") {
        const on = idx.filter((i) => s.locs[i].root === rule.root);
        keep = on.length ? newest(on) : undefined;
      } else keep = rule.keep[id] != null && rule.keep[id] < s.locs.length ? rule.keep[id] : undefined;
      if (keep == null) {
        undecided++;
        continue;
      }
      const moves = idx.filter((i) => i !== keep);
      files += moves.reduce((a, i) => a + 1 + s.locs[i].also, 0);
      bytes += s.size * moves.length;
      rows.push({ item: { set: id, keep, moves }, name: s.name, size: s.size, keep: s.locs[keep], moves: moves.map((i) => s.locs[i]) });
    }
    return { rows, files, bytes, undecided };
  },
  apply: async (items: DupePlanItem[]): Promise<DupeApply> => {
    let moved = 0, movedBytes = 0;
    for (const it of items) {
      const s = state.sets.find((x) => x.id === it.set);
      if (!s || it.moves.includes(it.keep) || it.moves.length >= s.locs.length) continue;
      s.locs = s.locs.filter((_, i) => !it.moves.includes(i));
      moved += it.moves.length;
      movedBytes += it.moves.length * s.size;
      s.copies = s.locs.length;
      s.reclaimable = s.size * (s.copies - 1);
      s.drives = [...new Set(s.locs.map((l) => l.root))].sort();
    }
    state.sets = state.sets
      .filter((s) => s.copies > 1)
      .sort((a, b) => b.reclaimable - a.reclaimable)
      .map((s, i) => ({ ...s, id: i }));
    state.folders = [];
    const summary = demoSummary();
    return { report: { moved_files: moved, moved_bytes: movedBytes, skipped: [] }, summary: { ...summary, total: Math.max(0, summary.total - movedBytes) }, overview: overview() };
  },
};
