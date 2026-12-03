import { useCallback, useState } from "react";

// Settings live in localStorage on this machine only. Every access is guarded:
// storage can be unavailable, and the app must still work with defaults.
const PREFIX = "superblock:";

export function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writePref<T>(key: string, value: T) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: keep the in-memory value */
  }
}

/** useState that persists to localStorage. */
export function usePref<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readPref(key, fallback));
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const v = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
        writePref(key, v);
        return v;
      });
    },
    [key],
  );
  return [value, set] as const;
}

/** Folders skipped when scanning a root, saved per root. */
export const exclusionsKey = (root: string) => `exclude:${root.toLowerCase()}`;
