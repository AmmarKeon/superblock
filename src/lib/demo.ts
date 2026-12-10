// Made-up data for the browser demo and the README screenshots.
// Five drives with a believable folder tree. Nothing here comes from a real computer.
import type { Detail, Drive, FileItem, FolderFiles, FolderRow, Growth, Query, Summary, TopResult, UsedSource } from "./api";

const GB = 1024 ** 3;
const DAY = 86_400;
const now = Math.floor(Date.now() / 1000) - 120;

type Age = "fresh" | "active" | "mixed" | "old" | "ancient";
const AGE_MIX: Record<Age, number[]> = {
  fresh: [0.35, 0.3, 0.2, 0.1, 0.05, 0],
  active: [0.1, 0.15, 0.3, 0.2, 0.15, 0.1],
  mixed: [0.03, 0.07, 0.2, 0.25, 0.3, 0.15],
  old: [0, 0.01, 0.04, 0.1, 0.4, 0.45],
  ancient: [0, 0, 0, 0.02, 0.18, 0.8],
};
const NEWEST: Record<Age, number> = { fresh: 2, active: 9, mixed: 80, old: 420, ancient: 1500 };

// Category indices: 0 video, 1 apps, 2 images, 3 archives, 4 audio, 5 docs, 6 code, 7 cache, 8 other
type Leaf = [name: string, gb: number, files: number, cats: Record<number, number>, age: Age];
type Spec = { name: string; kids: (Spec | Leaf)[]; own?: [gb: number, files: number, cats: Record<number, number>, age: Age] };

const APPS = { 1: 1 };
const TREE: Spec[] = [
  {
    name: "C:\\",
    kids: [
      { name: "Windows", kids: [["WinSxS", 14.2, 62000, { 1: 0.9, 8: 0.1 }, "mixed"], ["System32", 9.4, 18000, APPS, "mixed"], ["Installer", 6.1, 900, { 1: 0.7, 3: 0.3 }, "old"], ["SoftwareDistribution", 3.2, 1200, { 7: 1 }, "fresh"]] },
      { name: "Program Files", kids: [["Adobe", 11.5, 24000, { 1: 0.8, 2: 0.2 }, "mixed"], ["JetBrains", 6.2, 41000, { 1: 0.5, 6: 0.5 }, "active"], ["NVIDIA Corporation", 3.8, 2100, APPS, "active"]] },
      {
        name: "Users",
        kids: [
          {
            name: "alex",
            kids: [
              { name: "AppData", kids: [{ name: "Local", kids: [["Docker", 38.4, 1200, { 3: 0.9, 8: 0.1 }, "active"], ["Temp", 7.9, 52000, { 7: 1 }, "fresh"], ["Spotify", 4.6, 3100, { 7: 0.8, 4: 0.2 }, "fresh"]] }, { name: "Roaming", kids: [["Code", 2.1, 8000, { 6: 0.6, 7: 0.4 }, "fresh"], ["discord", 1.4, 4100, { 7: 1 }, "fresh"]] }] },
              ["Downloads", 21.6, 640, { 3: 0.6, 0: 0.3, 8: 0.1 }, "mixed"],
              ["Documents", 4.3, 3100, { 5: 0.8, 2: 0.2 }, "old"],
              ["Desktop", 1.2, 210, { 2: 0.5, 5: 0.5 }, "active"],
            ],
          },
        ],
      },
    ],
  },
  {
    name: "D:\\",
    kids: [
      {
        name: "SteamLibrary",
        kids: [
          {
            name: "steamapps",
            kids: [
              { name: "common", kids: [["Call of Duty", 231.4, 1900, APPS, "active"], ["Microsoft Flight Simulator", 174.2, 98000, { 1: 0.7, 2: 0.3 }, "ancient"], ["Baldur's Gate 3", 149.6, 4100, APPS, "old"], ["Starfield", 126.3, 2300, { 1: 0.9, 0: 0.1 }, "mixed"], ["Red Dead Redemption 2", 119.8, 2600, APPS, "ancient"], ["Cyberpunk 2077", 88.2, 3100, APPS, "mixed"], ["Elden Ring", 49.5, 1400, APPS, "old"], ["Hades II", 9.8, 2200, APPS, "fresh"]] },
              ["workshop", 18.9, 5200, { 1: 0.6, 8: 0.4 }, "mixed"],
              ["shadercache", 12.7, 30000, { 7: 1 }, "active"],
            ],
          },
        ],
      },
      { name: "Epic Games", kids: [["GTA V", 95.4, 600, APPS, "ancient"], ["Fortnite", 38.1, 900, APPS, "fresh"]] },
      { name: "Battle.net", kids: [["Overwatch", 52.3, 700, APPS, "active"], ["Diablo IV", 87.6, 900, APPS, "old"]] },
    ],
  },
  {
    name: "E:\\",
    kids: [
      { name: "Videos", own: [18.4, 7, { 0: 0.9, 5: 0.1 }, "fresh"], kids: [{ name: "Camera", kids: [["2021", 412, 2800, { 0: 0.95, 2: 0.05 }, "ancient"], ["2022", 538, 3400, { 0: 1 }, "ancient"], ["2023", 611, 4100, { 0: 1 }, "old"], ["2024", 402, 2600, { 0: 1 }, "mixed"], ["2025", 184, 1300, { 0: 1 }, "fresh"]] }, ["Renders", 233, 600, { 0: 1 }, "mixed"]] },
      { name: "Photos", kids: [["RAW", 689, 62000, { 2: 1 }, "old"], ["Exports", 88, 14000, { 2: 1 }, "mixed"]] },
      { name: "Music", kids: [["Library", 164, 21000, { 4: 1 }, "ancient"], ["Stems", 41, 3800, { 4: 1 }, "mixed"]] },
      { name: "Projects", kids: [["Premiere", 126, 9000, { 0: 0.5, 8: 0.5 }, "mixed"], ["Media Cache", 71, 30000, { 7: 1 }, "active"]] },
    ],
  },
  {
    name: "F:\\",
    kids: [
      {
        name: "code",
        kids: [
          { name: "ml-experiments", kids: [["checkpoints", 176, 120, APPS, "mixed"], ["datasets", 142, 1800000, { 2: 0.6, 8: 0.4 }, "old"], ["wandb", 6.4, 41000, { 7: 0.7, 6: 0.3 }, "active"]] },
          { name: "monorepo", kids: [["node_modules", 14.2, 412000, { 6: 0.9, 8: 0.1 }, "active"], [".git", 3.9, 22000, { 6: 1 }, "active"], ["dist", 1.1, 9000, { 6: 1 }, "fresh"]] },
          { name: "rust-tools", kids: [["target", 31.5, 88000, { 6: 1 }, "fresh"]] },
        ],
      },
      { name: "VMs", kids: [["windows-dev", 128, 9, { 3: 1 }, "mixed"], ["ubuntu-22.04", 64, 12, { 3: 1 }, "old"]] },
      { name: "Clients", kids: [["Archive", 47, 39000, { 5: 0.5, 3: 0.5 }, "ancient"], ["Active", 12, 8000, { 5: 0.7, 2: 0.3 }, "fresh"]] },
    ],
  },
  {
    name: "G:\\",
    kids: [
      { name: "Backups", kids: [["Laptop-2024", 701, 1600000, { 3: 0.4, 2: 0.3, 5: 0.2, 8: 0.1 }, "old"], ["Laptop-2023", 612, 1400000, { 3: 0.4, 2: 0.3, 5: 0.2, 8: 0.1 }, "ancient"], ["Phone", 233, 98000, { 2: 0.6, 0: 0.4 }, "mixed"]] },
      ["ISOs", 72, 41, { 3: 1 }, "ancient"],
    ],
  },
];

export const DEMO_DRIVES: Drive[] = [
  { root: "C:\\", label: "Windows", fs: "NTFS", kind: "fixed", total: 512 * GB, free: 0 },
  { root: "D:\\", label: "Games", fs: "NTFS", kind: "fixed", total: 2048 * GB, free: 0 },
  { root: "E:\\", label: "Media", fs: "NTFS", kind: "fixed", total: 4096 * GB, free: 0 },
  { root: "F:\\", label: "Work", fs: "NTFS", kind: "fixed", total: 1024 * GB, free: 0 },
  { root: "G:\\", label: "Backup", fs: "exFAT", kind: "removable", total: 2048 * GB, free: 0 },
];

type N = FolderRow & { parent: number; kids: number[] };
const nodes: N[] = [];
const ageCat = Array.from({ length: 6 }, () => Array(9).fill(0));
const usedCat = Array.from({ length: 6 }, () => Array(9).fill(0));
// Folders you still open are fresher by last opened than by last changed: 0, 1 or 2 buckets.
let leafNo = 0;

function blank(name: string, path: string, depth: number, parent: number): N {
  const n: N = { id: nodes.length, name, path, depth, size: 0, own_size: 0, own_files: 0, files: 0, dirs: 0, newest: 0, denied: false, age: Array(6).fill(0), cat: Array(9).fill(0), used_age: Array(6).fill(0), newest_used: 0, children: 0, key: 0, parent, kids: [] };
  nodes.push(n);
  return n;
}

function build(item: Spec | Leaf, parent: number, depth: number, parentPath: string): N {
  const isLeaf = Array.isArray(item);
  const name = isLeaf ? item[0] : item.name;
  const path = depth === 1 ? name : parentPath.endsWith("\\") ? parentPath + name : `${parentPath}\\${name}`;
  const n = blank(name, path, depth, parent);
  const ownSpec = isLeaf ? (item.slice(1) as [number, number, Record<number, number>, Age]) : item.own;
  if (ownSpec) {
    const [gb, files, cats, age] = ownSpec;
    const bytes = gb * GB;
    n.own_size = bytes;
    n.own_files = files;
    for (const [c, share] of Object.entries(cats)) n.cat[Number(c)] = bytes * share;
    AGE_MIX[age].forEach((a, i) => {
      n.age[i] = bytes * a;
      for (const [c, share] of Object.entries(cats)) ageCat[i][Number(c)] += bytes * a * share;
    });
    n.newest = now - NEWEST[age] * DAY;
    const shift = leafNo++ % 3;
    AGE_MIX[age].forEach((a, i) => {
      const j = Math.max(0, i - shift);
      n.used_age[j] += bytes * a;
      for (const [c, share] of Object.entries(cats)) usedCat[j][Number(c)] += bytes * a * share;
    });
    n.newest_used = Math.max(n.newest, now - NEWEST[age] * [1, 0.35, 0.05][shift] * DAY);
  }
  if (!isLeaf) {
    for (const k of item.kids) {
      const c = build(k, n.id, depth + 1, path);
      n.kids.push(c.id);
    }
  }
  n.size = n.own_size;
  n.files = n.own_files;
  for (const id of n.kids) {
    const c = nodes[id];
    n.size += c.size;
    n.files += c.files;
    n.dirs += c.dirs + 1;
    n.newest = Math.max(n.newest, c.newest);
    n.newest_used = Math.max(n.newest_used, c.newest_used);
    for (let i = 0; i < 6; i++) n.used_age[i] += c.used_age[i];
    for (let i = 0; i < 6; i++) n.age[i] += c.age[i];
    for (let i = 0; i < 9; i++) n.cat[i] += c.cat[i];
  }
  n.kids.sort((a, b) => nodes[b].size - nodes[a].size);
  n.children = n.kids.length;
  return n;
}

const root = blank("All drives", "All drives", 0, -1);
for (const d of TREE) root.kids.push(build(d, 0, 1, "").id);
for (const id of root.kids) {
  const c = nodes[id];
  root.size += c.size;
  root.files += c.files;
  root.dirs += c.dirs + 1;
  root.newest = Math.max(root.newest, c.newest);
  root.newest_used = Math.max(root.newest_used, c.newest_used);
  for (let i = 0; i < 6; i++) root.used_age[i] += c.used_age[i];
  for (let i = 0; i < 6; i++) root.age[i] += c.age[i];
  for (let i = 0; i < 9; i++) root.cat[i] += c.cat[i];
}
root.kids.sort((a, b) => nodes[b].size - nodes[a].size);
root.children = root.kids.length;
// Drives are a bit fuller than what the scan sees (system files, restore points).
for (const d of DEMO_DRIVES) {
  const n = nodes.find((x) => x.depth === 1 && x.name === d.root)!;
  d.free = Math.max(0, d.total - n.size * 1.04);
}

const row = (n: N, key = n.size): FolderRow => ({ ...n, key, children: n.kids.length });
const isHot = (n: N) => n.size >= root.size / 10_000 && (n.kids.length === 0 || nodes[n.kids[0]].size * 2 < n.size);
const unopened = (n: N) => n.newest_used > 0 && now - n.newest_used > 365 * DAY;
// ?used=off turns last opened off on every drive, ?used=some on the last two; the default has a
// partial C: (Windows decides for itself) and reliable others.
const usedMode = typeof location !== "undefined" ? new URLSearchParams(location.search).get("used") : null;
const kindOf = (root: string, i: number): UsedSource["kind"] =>
  usedMode === "off" || (usedMode === "some" && i >= 3) ? "unavailable" : root === "C:\\" ? "partial" : "reliable";
const REASON = { reliable: "ntfs-on", partial: "ntfs-system", unavailable: "ntfs-off" } as const;
const usedSources = (): UsedSource[] =>
  DEMO_DRIVES.map((d, i) => {
    const kind = kindOf(d.root, i);
    return { root: d.root, kind, coverage: kind === "partial" ? 0.62 : 1, reason: d.fs === "exFAT" && kind !== "unavailable" ? "fat" : REASON[kind] };
  });
const blindDrive = (n: N) => {
  let d = n;
  while (d.depth > 1) d = nodes[d.parent];
  return d.depth === 1 && usedSources().find((x) => x.root === d.name)?.kind === "unavailable";
};
const dormant = (n: N) => n.newest > 0 && now - n.newest > 365 * DAY;

export function demoTop(q: Query): TopResult {
  const base = q.within ?? null;
  const inside = (n: N) => {
    if (base == null) return n.depth >= 2;
    for (let p = n.parent; p !== -1; p = nodes[p].parent) if (p === base) return true;
    return false;
  };
  const baseDepth = base == null ? 1 : nodes[base].depth;
  const s = q.search?.toLowerCase();
  const hits: FolderRow[] = [];
  for (const n of nodes) {
    if (n.id === 0 || !inside(n)) continue;
    const rel = n.depth - baseDepth;
    if (rel < (q.min_depth ?? 0) || rel > (q.max_depth ?? 99)) continue;
    if (q.mode === "hotspot" && !isHot(n)) continue;
    const size = q.mode === "own" ? n.own_size : n.size;
    let key = size;
    if (q.sort === "cold") key = n.age[4] + n.age[5];
    if (q.sort === "files") key = n.files;
    if (q.sort === "cat") key = n.cat[q.cat ?? 0];
    if (q.sort === "notopened") key = blindDrive(n) ? 0 : n.used_age[4] + n.used_age[5];
    if (q.sort === "unopened") key = !blindDrive(n) && unopened(n) && !(n.parent > 0 && unopened(nodes[n.parent])) ? n.size : 0;
    if (q.sort === "dormant") key = dormant(n) && !(n.parent > 0 && dormant(nodes[n.parent])) ? n.size : 0;
    if (key <= 0 || (s && !n.name.toLowerCase().includes(s))) continue;
    hits.push(row(n, key));
  }
  hits.sort((a, b) => b.key - a.key);
  return { rows: hits.slice(0, q.limit ?? 300), matched: hits.length, matched_key_sum: hits.reduce((a, r) => a + r.key, 0) };
}

export function demoDetail(id: number): Detail {
  const n = nodes[id] ?? root;
  const crumbs = [];
  for (let p = n.parent; p !== -1; p = nodes[p].parent) crumbs.unshift({ id: p, name: nodes[p].name });
  return { folder: row(n), crumbs, children: n.kids.map((k) => row(nodes[k])) };
}

const DEMO_NAMES: Record<number, [string, string][]> = {
  0: [["clip", "mp4"], ["footage", "mov"], ["render", "mkv"], ["take", "braw"]],
  1: [["data", "pak"], ["assets", "ucas"], ["weights", "safetensors"], ["engine", "bin"], ["runtime", "dll"]],
  2: [["IMG", "cr3"], ["DSC", "arw"], ["photo", "jpg"], ["composite", "psd"]],
  3: [["disk", "vhdx"], ["archive", "zip"], ["installer", "iso"], ["backup", "7z"]],
  4: [["track", "flac"], ["master", "wav"], ["mix", "mp3"]],
  5: [["report", "pdf"], ["notes", "docx"], ["mailbox", "pst"], ["sheet", "xlsx"]],
  6: [["bundle", "pack"], ["lib", "rlib"], ["index", "ts"], ["module", "rs"]],
  7: [["cache", "cache"], ["session", "log"], ["scratch", "tmp"]],
  8: [["save", "dat"], ["blob", "bin"], ["config", "cfg"]],
};

/** Made-up direct files for a demo folder, shaped from its own_size, own_files and categories. */
export function demoFiles(id: number, limit = 200): FolderFiles {
  const n = nodes[id];
  if (!n || n.id === 0 || n.own_files <= 0 || n.own_size <= 0) return { files: [], total_files: 0, total_bytes: 0 };
  const count = Math.min(n.own_files, Math.max(1, Math.min(limit, 80)));
  const cats = n.cat.map((v, c) => ({ c, v })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  if (!cats.length) cats.push({ c: 8, v: n.own_size });
  const slug = n.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "file";
  // Zipf-like weights so the top few files are clearly largest and add up plausibly.
  const weights = Array.from({ length: count }, (_, i) => 1 / (i + 1.4) ** 1.15);
  const wSum = weights.reduce((a, b) => a + b, 0);
  const scale = n.own_files > count ? 0.72 : 1;
  const files: FileItem[] = weights.map((w, i) => {
    const cat = cats[i % cats.length].c;
    const pool = DEMO_NAMES[cat] ?? DEMO_NAMES[8];
    const [stem, ext] = pool[(i + id) % pool.length];
    const num = String(i + 1).padStart(2, "0");
    const name = `${i < 3 ? slug : stem}_${num}.${ext}`;
    const path = n.path.endsWith("\\") ? `${n.path}${name}` : `${n.path}\\${name}`;
    const size = Math.max(4096, Math.round((n.own_size * scale * w) / wSum));
    const mtime = Math.max(0, n.newest - i * 11 * DAY);
    return { name, path, size, mtime, cat, cloud: false };
  });
  files.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  return { files, total_files: n.own_files, total_bytes: n.own_size };
}

export const demoIdFor = (path: string) => nodes.find((n) => n.path.toLowerCase() === path.toLowerCase())?.id ?? 0;

// Extensions per category: [ext, share of the category's bytes, average file size].
const EXTS: [string, number, number, number][] = [
  ["mp4", 0, 0.55, 900e6], ["mov", 0, 0.25, 1.4e9], ["mkv", 0, 0.12, 2.1e9], ["braw", 0, 0.08, 3.5e9],
  ["pak", 1, 0.3, 1.8e9], ["ucas", 1, 0.15, 2.4e9], ["safetensors", 1, 0.12, 4.2e9], ["bin", 1, 0.1, 60e6], ["vpk", 1, 0.1, 400e6], ["dll", 1, 0.1, 3e6], ["exe", 1, 0.05, 40e6], ["msi", 1, 0.03, 120e6], ["dds", 1, 0.05, 6e6],
  ["cr3", 2, 0.4, 32e6], ["jpg", 2, 0.25, 4e6], ["arw", 2, 0.15, 48e6], ["png", 2, 0.1, 1.2e6], ["psd", 2, 0.05, 180e6], ["dng", 2, 0.05, 25e6],
  ["vhdx", 3, 0.5, 30e9], ["zip", 3, 0.2, 400e6], ["iso", 3, 0.1, 5e9], ["7z", 3, 0.1, 900e6], ["rar", 3, 0.05, 300e6], ["cab", 3, 0.05, 30e6],
  ["flac", 4, 0.6, 32e6], ["mp3", 4, 0.3, 8e6], ["wav", 4, 0.1, 55e6],
  ["pdf", 5, 0.5, 2.5e6], ["pst", 5, 0.15, 3e9], ["docx", 5, 0.2, 400e3], ["xlsx", 5, 0.1, 300e3], ["txt", 5, 0.05, 20e3],
  ["js", 6, 0.2, 25e3], ["pack", 6, 0.2, 200e6], ["rlib", 6, 0.2, 2e6], ["json", 6, 0.15, 12e3], ["py", 6, 0.1, 8e3], ["ts", 6, 0.1, 9e3], ["rs", 6, 0.05, 15e3],
  ["tmp", 7, 0.3, 2e6], ["cache", 7, 0.3, 500e3], ["log", 7, 0.2, 300e3], ["etl", 7, 0.1, 8e6], ["dmp", 7, 0.1, 400e6],
  ["", 8, 0.4, 1e6], ["dat", 8, 0.3, 30e6], ["sav", 8, 0.2, 5e6], ["cfg", 8, 0.1, 4e3],
];

export function demoSummary(): Summary {
  const cats = root.cat;
  const exts = EXTS.map(([ext, cat, share, avg]) => ({ ext, cat, bytes: cats[cat] * share, count: Math.max(1, Math.round((cats[cat] * share) / avg)) })).sort((a, b) => b.bytes - a.bytes);
  const catFiles = Array(9).fill(0);
  for (const e of exts) catFiles[e.cat] += e.count;
  const depth: { bytes: number; folders: number }[] = [];
  for (const n of nodes) {
    (depth[n.depth] ??= { bytes: 0, folders: 0 }).bytes += n.own_size;
    depth[n.depth].folders += Math.round(1 + n.files / 60);
  }
  const months = Array.from({ length: 240 }, (_, i) => {
    const year = new Date().getFullYear() - Math.floor(i / 12);
    const base = root.size * 0.0035 * Math.exp(-i / 70);
    const camera = year >= 2021 && year <= 2025 ? root.size * 0.004 * (0.6 + 0.4 * Math.sin(i * 1.7)) : 0;
    const spikes = [3, 14, 27, 41, 60].includes(i) ? root.size * 0.02 : 0;
    return Math.max(0, base + camera + spikes);
  });
  const pareto: [number, number][] = Array.from({ length: 101 }, (_, i) => {
    const x = 10 ** (-2 + (4 * i) / 100);
    return [x, Math.min(100, 100 * (x / 100) ** 0.1)];
  });
  const disk = DEMO_DRIVES.reduce((a, d) => [a[0] + d.total, a[1] + d.free], [0, 0]);
  const dorm = nodes.filter((n) => n.id > 0 && dormant(n) && !(n.parent > 0 && dormant(nodes[n.parent])));
  const srcs = usedSources();
  const okRoots = srcs.filter((x) => x.kind !== "unavailable").map((x) => x.root);
  const okDrives = root.kids.map((id) => nodes[id]).filter((d) => okRoots.includes(d.name));
  const usedAges = [0, 1, 2, 3, 4, 5].map((i) => okDrives.reduce((a, d) => a + d.used_age[i], 0));
  const usedCatOk = usedCat.map((row, i) => row.map((v) => (okDrives.length === DEMO_DRIVES.length ? v : v * (usedAges[i] / Math.max(1, root.used_age[i])))) );
  const unop = nodes.filter((n) => n.id > 0 && !blindDrive(n) && unopened(n) && !(n.parent > 0 && unopened(nodes[n.parent])));
  const usedFiles = srcs.reduce((a, x) => (x.kind === "unavailable" ? a : a + x.coverage), 0) / Math.max(1, srcs.filter((x) => x.kind !== "unavailable").length);
  return {
    root: "All drives",
    roots: DEMO_DRIVES.map((d) => d.root),
    excluded: [],
    dormant_bytes: dorm.reduce((a, n) => a + n.size, 0),
    dormant_folders: 38_412,
    scanned_at: now,
    duration_ms: 41_870,
    total: root.size,
    files: 6_318_904,
    dirs: 1_284_331,
    denied: 214,
    cloud_bytes: 46.2 * GB,
    cloud_files: 18_204,
    disk_total: disk[0],
    disk_free: disk[1],
    cats,
    cat_files: catFiles,
    ages: root.age,
    age_cat: ageCat,
    exts,
    ext_count: 3_417,
    months,
    months_older: 3.1 * GB,
    depth,
    pareto,
    pareto_marks: [0.1, 10.7, 34.8, 90.4],
    empty_folders: 18_234,
    hotspots: nodes.filter((n) => n.id > 0 && isHot(n)).length * 41,
    used_ages: usedAges,
    used_age_cat: usedCatOk,
    used_total: okDrives.reduce((a, d) => a + d.size, 0),
    used_coverage: usedFiles,
    used_sources: srcs,
    unopened_bytes: unop.reduce((a, n) => a + n.size, 0),
    unopened_folders: unop.length * 41,
  };
}

export function demoGrowth(): Growth {
  const leaves = nodes.filter((n) => n.kids.length === 0);
  const pick = [3, 7, 11, 16, 19, 22, 25, 30, 33, 36, 40, 44, 47, 50, 53, 56].map((i) => leaves[i % leaves.length]);
  const rows = pick.map((n, i) => {
    const delta = Math.round(n.size * [0.08, -0.12, 0.05, 0.31, -0.4, 0.02, 0.15, -0.06, 0.22, -0.03, 0.09, -0.18, 0.04, 0.11, -0.07, 0.03][i]);
    return { path: n.path, before: n.size - delta, after: n.size, delta };
  });
  rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const grew = rows.filter((r) => r.delta > 0).reduce((a, r) => a + r.delta, 0);
  const shrank = -rows.filter((r) => r.delta < 0).reduce((a, r) => a + r.delta, 0);
  const history = [92, 78, 63, 49, 35, 21, 7, 0].map((d, i) => ({
    at: now - d * DAY,
    total: root.size - (grew - shrank) * (1 - i / 7) * 3 + Math.sin(i * 1.3) * 40 * GB,
    files: 6_300_000,
    dirs: 1_280_000,
  }));
  return { prev_at: now - 7 * DAY, prev_total: root.size - (grew - shrank), total: root.size, grew, shrank, new_folders: 1_204, gone_folders: 377, rows, history };
}
