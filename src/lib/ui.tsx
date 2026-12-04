import { createContext, useContext, useMemo, type ReactNode } from "react";
import { usePref } from "./prefs";

// App-wide view preferences, saved locally: which widgets each tab shows,
// and which file categories are switched off in charts. The detail level
// adds progressive disclosure on top: "essentials" shows the friendliest
// subset of each tab, "all" shows everything (the technical default).
export type DetailLevel = "essentials" | "all";

type Ctx = {
  isShown: (tab: string, id: string) => boolean;
  toggleWidget: (tab: string, id: string) => void;
  hiddenCats: number[];
  toggleCat: (i: number) => void;
  showAllCats: () => void;
  level: DetailLevel;
  setLevel: (l: DetailLevel) => void;
};

const UiContext = createContext<Ctx | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
  const [hiddenWidgets, setHiddenWidgets] = usePref<Record<string, string[]>>("hidden-widgets", {});
  const [hiddenCats, setHiddenCats] = usePref<number[]>("hidden-categories", []);
  const [level, setLevel] = usePref<DetailLevel>("detail-level", "all");
  const value = useMemo<Ctx>(
    () => ({
      isShown: (tab, id) => !(hiddenWidgets[tab] ?? []).includes(id),
      toggleWidget: (tab, id) =>
        setHiddenWidgets((prev) => {
          const list = prev[tab] ?? [];
          return { ...prev, [tab]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] };
        }),
      hiddenCats,
      toggleCat: (i) => setHiddenCats((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i])),
      showAllCats: () => setHiddenCats([]),
      level,
      setLevel,
    }),
    [hiddenWidgets, hiddenCats, level, setHiddenWidgets, setHiddenCats, setLevel],
  );
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi(): Ctx {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useUi outside UiProvider");
  return ctx;
}

/** `shown("timeline")` for one tab. */
export function useShown(tab: string) {
  const { isShown } = useUi();
  return (id: string) => isShown(tab, id);
}

/**
 * Essentials-aware variant: in Essentials mode only the tab's essential
 * widgets show. The pencil still controls visibility in both modes.
 */
export function useShownLevel(tab: string, essentials: readonly string[]) {
  const { isShown, level } = useUi();
  return (id: string) => isShown(tab, id) && (level === "all" || essentials.includes(id));
}

export type WidgetDef = { id: string; label: string; group: "Charts" | "Numbers" | "Tables" | "Lists" };

const platform = typeof navigator !== "undefined" ? navigator.userAgent : "";
export const isMac = /Mac/i.test(platform);
export const isWindows = /Windows/i.test(platform);
export const fileManager = isWindows ? "Explorer" : isMac ? "Finder" : "file manager";
export const trashName = isWindows ? "Recycle Bin" : "Trash";
export const modKey = isMac ? "⌘" : "Ctrl";
