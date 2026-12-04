import { useSyncExternalStore } from "react";
import { inTauri } from "./api";
import { readPref, writePref } from "./prefs";

/**
 * Light, dark, or follow the system. Saved as `superblock:theme`.
 *
 * The choice reaches the page through Astryx's <Theme mode> (main.tsx), which
 * sets `data-theme` on <html>; the colour tokens in styles.css key off that
 * attribute, and with none they follow `prefers-color-scheme`. In the desktop
 * app the window's title bar is told too, so it matches the page.
 */
export type ThemeChoice = "system" | "light" | "dark";

export const THEME_CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const KEY = "theme";
const isChoice = (v: unknown): v is ThemeChoice => v === "system" || v === "light" || v === "dark";

/** `?theme=light|dark` forces a theme for this page load without saving it (screenshots). */
function fromUrl(): ThemeChoice | null {
  if (typeof location === "undefined") return null;
  const v = new URLSearchParams(location.search).get("theme");
  return isChoice(v) ? v : null;
}

let current: ThemeChoice = fromUrl() ?? (() => {
  const saved = readPref<unknown>(KEY, "system");
  return isChoice(saved) ? saved : "system";
})();
const listeners = new Set<() => void>();

function applyToWindow(choice: ThemeChoice) {
  if (!inTauri) return;
  import("@tauri-apps/api/window")
    .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(choice === "system" ? null : choice))
    .catch(() => {
      /* the title bar keeps the system theme; the page still follows the choice */
    });
}
applyToWindow(current);

export function getTheme(): ThemeChoice {
  return current;
}

export function setTheme(choice: ThemeChoice) {
  if (choice === current) return;
  current = choice;
  writePref(KEY, choice);
  applyToWindow(choice);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The saved theme choice, re-rendering when it changes anywhere. */
export function useTheme(): ThemeChoice {
  return useSyncExternalStore(subscribe, getTheme, getTheme);
}
