import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { readPref, usePref } from "./prefs";

// App-wide view preferences, saved locally: how much each tab shows, and which
// file categories are switched off in charts.
//
// One view switch decides how much each tab shows:
// - "simple": the friendliest widgets of each tab, with a plain explanation under every panel.
// - "full":   every chart, number and control (the default).
// - "custom": the widgets the user picked with the pencil. Editing with the pencil
//             in Simple or Full starts from what is on screen and switches here.
export type ViewLevel = "simple" | "full" | "custom";

export type WidgetDef = {
  id: string;
  label: string;
  group: "Charts" | "Numbers" | "Tables" | "Lists";
  /** Shown in Simple. */
  simple?: boolean;
};

type Ctx = {
  /** Whether a widget shows at the current view level. */
  isShown: (tab: string, id: string) => boolean;
  /** Pencil switch: flips one widget and makes the view Custom. */
  toggleWidget: (tab: string, id: string) => void;
  hiddenCats: number[];
  toggleCat: (i: number) => void;
  showAllCats: () => void;
  level: ViewLevel;
  setLevel: (l: ViewLevel) => void;
  /** True once the user has made Custom choices that can be restored. */
  hasCustom: boolean;
};

const UiContext = createContext<Ctx | null>(null);

const LEVEL_KEY = "view-level";
const LEVELS: readonly ViewLevel[] = ["simple", "full", "custom"];

/**
 * The saved view level. Builds before the Simple / Full / Custom switch saved
 * "detail-level" as "essentials" or "all": Essentials becomes Simple; All becomes
 * Full, or Custom when the pencil had hidden something, so nobody's screen changes.
 */
export function initialLevel(): ViewLevel {
  const saved = readPref<string | null>(LEVEL_KEY, null);
  if (saved && (LEVELS as readonly string[]).includes(saved)) return saved as ViewLevel;
  const old = readPref<string | null>("detail-level", null);
  if (old === "essentials") return "simple";
  const hidden = readPref<Record<string, unknown>>("hidden-widgets", {});
  const edited = hidden && typeof hidden === "object" && Object.values(hidden).some((v) => Array.isArray(v) && v.length > 0);
  return edited ? "custom" : "full";
}

export function UiProvider({ tabs, children }: { tabs: readonly { id: string; widgets: WidgetDef[] }[]; children: ReactNode }) {
  const [hiddenWidgetsRaw, setHiddenWidgets] = usePref<Record<string, string[]>>("hidden-widgets", {});
  const hiddenWidgets = hiddenWidgetsRaw && typeof hiddenWidgetsRaw === "object" ? hiddenWidgetsRaw : {};
  const [customSaved, setCustomSaved] = usePref<boolean>("custom-saved", Object.keys(hiddenWidgets).length > 0);
  const [hiddenCatsRaw, setHiddenCats] = usePref<number[]>("hidden-categories", []);
  // Stored prefs are untrusted input (hand edits, older builds, corrupt writes):
  // normalize so one bad value can never blank a tab.
  const hiddenCats = useMemo(
    () => (Array.isArray(hiddenCatsRaw) ? hiddenCatsRaw.filter((i) => Number.isInteger(i) && i >= 0 && i < 9) : []),
    [hiddenCatsRaw],
  );
  const [firstLevel] = useState(initialLevel);
  const [levelRaw, setLevelRaw] = usePref<ViewLevel>(LEVEL_KEY, firstLevel);
  const level: ViewLevel = (LEVELS as readonly string[]).includes(levelRaw) ? levelRaw : "full";

  const value = useMemo<Ctx>(() => {
    const defsOf = (tab: string) => tabs.find((t) => t.id === tab)?.widgets ?? [];
    const byLevel = (l: ViewLevel, tab: string, id: string): boolean => {
      if (l === "full") return true;
      if (l === "simple") {
        const def = defsOf(tab).find((d) => d.id === id);
        // A tab that marks nothing as Simple shows everything in Simple too.
        return def ? !!def.simple || !defsOf(tab).some((d) => d.simple) : true;
      }
      const list = hiddenWidgets[tab];
      return !(Array.isArray(list) && list.includes(id));
    };
    /** What is hidden on screen right now, for every tab: where Custom starts from. */
    const onScreen = () => {
      const next: Record<string, string[]> = {};
      for (const t of tabs) next[t.id] = t.widgets.filter((w) => !byLevel(level, t.id, w.id)).map((w) => w.id);
      return next;
    };
    return {
      isShown: (tab, id) => byLevel(level, tab, id),
      toggleWidget: (tab, id) => {
        const next = onScreen();
        const list = next[tab] ?? [];
        next[tab] = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
        setHiddenWidgets(next);
        setCustomSaved(true);
        setLevelRaw("custom");
      },
      hiddenCats,
      toggleCat: (i) => setHiddenCats((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i])),
      showAllCats: () => setHiddenCats([]),
      level,
      setLevel: (l) => {
        // The first time Custom is picked it starts from what is on screen.
        if (l === "custom" && !customSaved) {
          setHiddenWidgets(onScreen());
          setCustomSaved(true);
        }
        setLevelRaw(l);
      },
      hasCustom: customSaved,
    };
  }, [tabs, hiddenWidgets, hiddenCats, level, customSaved, setHiddenWidgets, setHiddenCats, setLevelRaw, setCustomSaved]);
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi(): Ctx {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useUi outside UiProvider");
  return ctx;
}

/** `shown("timeline")` for one tab, at the current view level. */
export function useShown(tab: string) {
  const { isShown } = useUi();
  return (id: string) => isShown(tab, id);
}

/** Simple shows plain explanations under panels; Full and Custom tuck them behind a `?`. */
export function useSimple() {
  return useUi().level === "simple";
}

const platform = typeof navigator !== "undefined" ? navigator.userAgent : "";
export const isMac = /Mac/i.test(platform);
export const isWindows = /Windows/i.test(platform);
export const fileManager = isWindows ? "Explorer" : isMac ? "Finder" : "file manager";
export const trashName = isWindows ? "Recycle Bin" : "Trash";
export const modKey = isMac ? "⌘" : "Ctrl";

/** A scan target's key as the backend stores it: case-insensitive on Windows (`target_key` in lib.rs). */
export const targetKey = (key: string) => (isWindows ? key.toLowerCase() : key);
