import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { version as packageVersion } from "../../package.json";
import { inTauri } from "./api";
import { readPref, writePref } from "./prefs";

// The updater (issue #11): the only part of Superblock that uses the network.
// The check and the download are made by tauri-plugin-updater's Rust side, so the
// window's content security policy still blocks every request from the page.

export const RELEASES_URL = "https://github.com/AmmarKeon/superblock/releases/latest";
export const AUTO_KEY = "update-auto";
const LAST_CHECK_KEY = "update-last-check";
const DAY_MS = 24 * 60 * 60 * 1000;

/** What a check found: enough to show it and install it. */
export type FoundUpdate = {
  version: string;
  notes: string;
  downloadAndInstall: (onProgress: (done: number, total: number | null) => void) => Promise<void>;
};

/** Who asked for the check: the startup check never shows "up to date" or errors. */
export type CheckSource = "startup" | "palette" | "settings";

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking"; source: CheckSource }
  | { kind: "current"; source: CheckSource; version: string }
  | { kind: "unreachable"; source: CheckSource; reason: string }
  /** `selfUpdate` is false for Linux .deb and .rpm installs: they get a Download link instead. */
  | { kind: "available"; version: string; notes: string; selfUpdate: boolean }
  | { kind: "downloading"; version: string; notes: string; done: number; total: number | null }
  | { kind: "installing"; version: string; notes: string }
  | { kind: "failed"; version: string; notes: string; reason: string };

let state: UpdateState = { kind: "idle" };
let found: FoundUpdate | null = null;
/** "Later" hides the banner until the next launch, or until the next check by hand. */
let hidden = false;
const subs = new Set<() => void>();

function set(next: UpdateState) {
  state = next;
  subs.forEach((s) => s());
}

const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => void subs.delete(cb);
};

export function useUpdate() {
  const s = useSyncExternalStore(subscribe, () => state);
  const isHidden = useSyncExternalStore(subscribe, () => hidden);
  return { state: s, hidden: isHidden };
}

export function hideUntilNextLaunch() {
  hidden = true;
  subs.forEach((s) => s());
}

/** Clears an "up to date" or "couldn't reach" result. */
export function dismissResult() {
  if (state.kind === "current" || state.kind === "unreachable") set({ kind: "idle" });
}

export const appVersion = async (): Promise<string> => {
  if (inTauri) return (await import("@tauri-apps/api/app")).getVersion();
  return packageVersion;
};

async function findUpdate(): Promise<FoundUpdate | null> {
  if (!inTauri) return (await import("./mock")).mockFindUpdate();
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check({ timeout: 30_000 });
  if (!update) return null;
  return {
    version: update.version,
    notes: update.body?.trim() ?? "",
    downloadAndInstall: (onProgress) => {
      let done = 0;
      let total: number | null = null;
      return update.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? null;
        else if (e.event === "Progress") done += e.data.chunkLength;
        onProgress(done, total);
      });
    },
  };
}

async function canSelfUpdate(): Promise<boolean> {
  if (!inTauri) return (await import("./mock")).mockCanSelfUpdate();
  return invoke<boolean>("can_self_update").catch(() => true);
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e)) || "Unknown error";

/** Checks GitHub now. Never throws: the result goes into the state. */
export async function checkForUpdates(source: CheckSource) {
  // Never interrupt a download or install, and never run two checks at once.
  if (state.kind === "checking" || state.kind === "downloading" || state.kind === "installing") return;
  if (source !== "startup") hidden = false;
  const before = state;
  set({ kind: "checking", source });
  try {
    const update = await findUpdate();
    writePref(LAST_CHECK_KEY, Date.now());
    found = update;
    if (update) set({ kind: "available", version: update.version, notes: update.notes, selfUpdate: await canSelfUpdate() });
    else if (source === "startup") set({ kind: "idle" });
    else set({ kind: "current", source, version: await appVersion() });
  } catch (e) {
    // Offline or GitHub down: the startup check stays silent and the next launch tries again.
    if (source === "startup") set(before);
    else set({ kind: "unreachable", source, reason: reason(e) });
  }
}

/** The startup check: only when the setting is on, at most once a day, after the window is up. */
export function checkAtStartup() {
  if (!readPref(AUTO_KEY, true)) return;
  // The browser demo's ?update=… mocks (lib/mock.ts) skip the once-a-day limit, so every reload shows them.
  const demo = !inTauri && new URLSearchParams(location.search).has("update");
  if (!demo && Date.now() - readPref(LAST_CHECK_KEY, 0) < DAY_MS) return;
  const t = setTimeout(() => void checkForUpdates("startup"), demo ? 500 : 4000);
  return () => clearTimeout(t);
}

/** Downloads, installs and relaunches. On failure nothing is installed and this version keeps running. */
export async function installUpdate() {
  if (!found || (state.kind !== "available" && state.kind !== "failed")) return;
  const { version, notes } = state;
  set({ kind: "downloading", version, notes, done: 0, total: null });
  try {
    await found.downloadAndInstall((done, total) => {
      if (state.kind === "downloading") set({ kind: "downloading", version, notes, done, total });
      if (total != null && done >= total) set({ kind: "installing", version, notes });
    });
    set({ kind: "installing", version, notes });
    // Windows quits inside downloadAndInstall and the installer restarts the app.
    // macOS and Linux AppImage need the relaunch.
    if (inTauri) await (await import("@tauri-apps/plugin-process")).relaunch();
    else (await import("./mock")).mockRelaunch();
  } catch (e) {
    set({ kind: "failed", version, notes, reason: reason(e) });
  }
}

export async function openReleasePage() {
  if (inTauri) await openUrl(RELEASES_URL);
  else window.open(RELEASES_URL, "_blank", "noopener");
}
