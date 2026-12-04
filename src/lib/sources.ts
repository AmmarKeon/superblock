import { useSyncExternalStore } from "react";
import { api } from "./api";
import { readPref, writePref } from "./prefs";

// "Find where downloads came from" (Settings). Off until the user turns it on.
const KEY = "sources";
const listeners = new Set<() => void>();

export const sourcesOn = () => readPref<boolean>(KEY, false);

/** Turning it off stops any pass and forgets everything read this session. */
export function setSourcesOn(on: boolean) {
  writePref(KEY, on);
  if (!on) void api.clearSources().catch(() => {});
  listeners.forEach((l) => l());
}

export function useSourcesOn(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    sourcesOn,
  );
}

/** A source's name as people read it: sites by domain, apps and zones with a word of context. */
export function sourceLabel(s: { domain: string; kind: string }): string {
  return s.kind === "app" ? `${s.domain} (app)` : s.kind === "zone" ? `${s.domain} (no address recorded)` : s.domain;
}
