import type { Summary, UsedSource } from "./api";
import { pct } from "./format";

const REASONS: Record<string, string> = {
  "ntfs-on": "Windows records when files are opened on this drive.",
  "ntfs-system": "Windows decides on its own whether to record opens on this drive, so some dates may be missing.",
  "ntfs-off": "Windows is set not to record when files are opened on this drive.",
  "ntfs-unknown": "Couldn't read the Windows setting for recording opens.",
  "no-opens": "Almost no file here shows an open after it was last written, so Windows is probably not recording them.",
  fat: "This drive keeps the date each file was last opened.",
  "fs-other": "Not sure this kind of drive records opens.",
  relatime: "Linux records opens on this drive, to the day.",
  strictatime: "Linux records every open on this drive.",
  noatime: "This drive is mounted not to record opens.",
  "mount-unknown": "Couldn't tell whether this drive records opens.",
  spotlight: "From Spotlight, which notes when you open a file.",
  "spotlight-off": "Spotlight has no dates for this drive (it isn't indexed).",
};

const norm = (p: string) => p.split("\\").join("/").replace(/\/+$/, "").toLowerCase();

/** The last-opened source of the scan root that holds `path`, if there is one. */
export function sourceFor(sources: UsedSource[], path: string): UsedSource | undefined {
  const p = norm(path);
  let best: UsedSource | undefined;
  for (const s of sources) {
    const r = norm(s.root);
    if ((p === r || p.startsWith(r + "/") || r === "") && (!best || r.length > norm(best.root).length)) best = s;
  }
  return best;
}

/** True when this folder's last-opened times can be shown. With no match (the All drives row) every drive must allow it. */
export function openedUsable(sources: UsedSource[], path: string): boolean {
  const s = sourceFor(sources, path);
  return s ? s.kind !== "unavailable" : sources.length > 0 && sources.every((x) => x.kind !== "unavailable");
}

export const reasonText = (s: UsedSource) => REASONS[s.reason] ?? "";

export const anyOpened = (sum: Summary) => sum.used_sources.some((s) => s.kind !== "unavailable");

/** One line about how far to trust last-opened figures, or "" when there is nothing to say. */
export function openedNote(sum: Summary): string {
  const srcs = sum.used_sources;
  const off = srcs.filter((s) => s.kind === "unavailable");
  const partial = srcs.some((s) => s.kind === "partial") || (sum.used_coverage < 0.9 && anyOpened(sum));
  const parts: string[] = [];
  if (partial) parts.push(`From ${pct(sum.used_coverage, 1)} of files; the rest use the date they were last changed.`);
  if (off.length > 0 && off.length < srcs.length) parts.push(`Left out: ${off.map((s) => s.root).join(", ")} (${reasonText(off[0]).replace(/\.$/, "").toLowerCase()}).`);
  return parts.join(" ");
}

/** Why last opened is missing, for when every drive is unavailable. */
export function noOpenedReason(sum: Summary): string {
  const s = sum.used_sources.find((x) => x.kind === "unavailable");
  return s ? reasonText(s) : "This scan has no record of when files were opened.";
}
