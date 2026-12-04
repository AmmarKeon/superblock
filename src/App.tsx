import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { open } from "@tauri-apps/plugin-dialog";
import { api, inTauri, onScan, type CachedScan, type Drive, type DupeApply, type Growth, type Progress, type Summary } from "./lib/api";
import { ago, bytes, duration, plural } from "./lib/format";
import { readPref, usePref, writePref } from "./lib/prefs";
import { modKey, trashName, UiProvider, useUi, type DetailLevel, type WidgetDef } from "./lib/ui";
import { PanelLeftIcon, PencilIcon, SettingsIcon } from "./lib/icons";
import { Settings } from "./settings/Settings";
import { UpdateBanner } from "./components/UpdateBanner";
import { checkForUpdates } from "./lib/updater";
import { Home } from "./views/Home";
import { Scanning } from "./views/Scanning";
import { Overview, OVERVIEW_WIDGETS } from "./views/Overview";
import { Folders, FOLDERS_WIDGETS } from "./views/Folders";
import { Types, TYPES_WIDGETS } from "./views/Types";
import { Age, AGE_WIDGETS } from "./views/Age";
import { GrowthView, GROWTH_WIDGETS } from "./views/Growth";
import { Duplicates, DUPLICATES_WIDGETS } from "./views/Duplicates";
import { Palette } from "./Palette";
import { ScanDialog, excludeKey, lastScanKey, targetKey, type LastScan, type ScanTarget } from "./components/ScanDialog";
import { FolderMenu, TrashDialog, targetFrom, type FolderTarget } from "./components/FolderMenu";
import { Customize } from "./components/Customize";
import logo from "./assets/logo-small.svg";

type Phase = "home" | "scanning" | "ready";
const VIEWS: readonly { id: string; label: string; widgets: WidgetDef[] }[] = [
  { id: "overview", label: "Overview", widgets: OVERVIEW_WIDGETS },
  { id: "folders", label: "Folders", widgets: FOLDERS_WIDGETS },
  { id: "types", label: "File types", widgets: TYPES_WIDGETS },
  { id: "age", label: "Age", widgets: AGE_WIDGETS },
  { id: "growth", label: "Growth", widgets: GROWTH_WIDGETS },
  { id: "duplicates", label: "Duplicates", widgets: DUPLICATES_WIDGETS },
];

const ALL_KEY = "all-drives";

export default function App() {
  return (
    <UiProvider>
      <Shell />
    </UiProvider>
  );
}

function Shell() {
  const [drives, setDrives] = useState<Drive[]>([]);
  const [phase, setPhase] = useState<Phase>("home");
  const [scanning, setScanning] = useState<ScanTarget | null>(null);
  const scanningRef = useRef<ScanTarget | null>(null);
  // The target the tabs are showing, and every target scanned since the app started.
  const [shown, setShown] = useState<ScanTarget | null>(null);
  const [cached, setCached] = useState<Record<string, CachedScan>>({});
  const scannedKeys = useMemo(() => new Set(Object.keys(cached)), [cached]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const summaryRef = useRef<Summary | null>(null);
  const setSummaryTracked = (s: Summary | null) => {
    summaryRef.current = s;
    setSummary(s);
  };
  // undefined while loading, null when there is no earlier scan to compare with.
  const [growth, setGrowth] = useState<Growth | null | undefined>(undefined);
  // Ticks once a minute while results are on screen so staleness pills and
  // relative times never freeze for an idling user.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (phase !== "ready") return;
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, [phase]);

  const [view, setView] = usePref<string>("view", "folders");
  const [railOpen, setRailOpen] = usePref("rail-open", true);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bumped so views refetch after a scan or a removal.
  const [scanId, setScanId] = useState(0);
  // Guards overlapping openTarget calls: only the latest click may show its results.
  const openNonce = useRef(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focus, setFocus] = useState<{ id: number; nonce: number } | null>(null);
  const [searchNonce, setSearchNonce] = useState(0);
  const [rankInside, setRankInside] = useState<{ id: number; name: string; nonce: number } | null>(null);
  const [asking, setAsking] = useState<ScanTarget | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; target: FolderTarget } | null>(null);
  const [trashing, setTrashing] = useState<{ target: FolderTarget; busy: boolean; error: string | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const realDrives = drives.filter((d) => d.kind !== "optical");
  const targetForDrive = (d: Drive): ScanTarget => ({ key: d.root, roots: [d.root], title: d.root.length <= 3 ? d.root.slice(0, 2) : d.root });
  const allTarget: ScanTarget = { key: ALL_KEY, roots: realDrives.map((d) => d.root), title: "All drives" };

  useEffect(() => {
    api.drives().then(setDrives).catch((e) => setError(String(e)));
  }, []);

  const refreshCached = () =>
    api
      .cached()
      .then((list) => setCached(Object.fromEntries(list.map((c) => [c.key, c]))))
      .catch(() => {});

  // Browser demo only: ?shot=<view|dialog|home>&mode=<folders mode>&open=<path> stages a screen
  // on the made-up demo data, for README screenshots.
  useEffect(() => {
    if (inTauri || !drives.length || phase !== "home") return;
    const q = new URLSearchParams(location.search);
    const shot = q.get("shot");
    if (!shot) return;
    if (q.get("mode")) writePref("folders-mode", q.get("mode"));
    if (q.get("rail") === "closed") setRailOpen(false);
    if (shot === "dialog") return setAsking(allTarget);
    if (shot === "home") return;
    setView(shot);
    startScan(allTarget, []);
  }, [drives]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(
    () =>
      onScan({
        progress: setProgress,
        done: (s) => {
          setSummaryTracked(s);
          setPhase("ready");
          setScanId((n) => n + 1);
          const t = scanningRef.current;
          if (t) {
            writePref<LastScan>(lastScanKey(t.key), { at: s.scanned_at, ms: s.duration_ms, files: s.files, total: s.total });
            setShown(t);
          }
          api.growth().then(setGrowth).catch(() => setGrowth(null));
          api.drives().then(setDrives).catch(() => {});
          refreshCached();
        },
        cancelled: () => setPhase((p) => (p === "scanning" ? (summaryRef.current ? "ready" : "home") : p)),
      }),
    [],
  );

  const startScan = useCallback(async (target: ScanTarget, exclude: string[]) => {
    setAsking(null);
    setError(null);
    setScanning(target);
    scanningRef.current = target;
    setProgress(null);
    setPhase("scanning");
    try {
      await api.scan(target.key, target.roots, exclude);
    } catch (e) {
      setError(String(e));
      setPhase((p) => (p === "scanning" ? "home" : p));
    }
  }, []);

  /** A target scanned this session opens at once; anything else asks before scanning. */
  const openTarget = async (target: ScanTarget) => {
    if (phase === "scanning") return;
    const nonce = ++openNonce.current;
    if (cached[targetKey(target.key)]) {
      const s = await api.open(target.key).catch(() => null);
      if (nonce !== openNonce.current) return; // a newer target won meanwhile
      if (s) {
        setSummaryTracked(s);
        setShown(target);
        setPhase("ready");
        setScanId((n) => n + 1);
        setGrowth(undefined);
        api.growth().then((g) => {
          if (nonce === openNonce.current) setGrowth(g);
        }).catch(() => {
          if (nonce === openNonce.current) setGrowth(null);
        });
        return;
      }
      refreshCached();
    }
    setAsking(target);
  };

  const pickFolder = async () => {
    if (!inTauri) return;
    const dir = await open({ directory: true, multiple: false, title: "Choose a folder to scan" });
    if (typeof dir === "string") openTarget({ key: dir, roots: [dir], title: dir });
  };

  const currentTarget = (): ScanTarget | null => (summary ? shown : null);
  const rescan = () => {
    const t = currentTarget();
    if (t) startScan(t, readPref<string[]>(excludeKey(t.key), []));
  };

  // Keyboard. No animation is tied to any of these.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setRailOpen((o) => !o);
        return;
      }
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable], dialog") || mod || e.altKey) return;
      if (phase === "ready") {
        const n = Number(e.key);
        if (n >= 1 && n <= VIEWS.length) setView(VIEWS[n - 1].id);
        if (e.key.toLowerCase() === "r") rescan();
        if (e.key === "/") {
          e.preventDefault();
          setView("folders");
          setSearchNonce((x) => x + 1);
        }
      }
      if (e.key === "Escape" && phase === "scanning") api.cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // One right-click menu for every folder anywhere in the app.
  useEffect(() => {
    const onContext = (e: MouseEvent) => {
      const el = e.target as Element;
      if (el.closest("input, textarea")) return; // keep copy/paste there
      e.preventDefault();
      const target = targetFrom(el);
      setMenu(target ? { x: e.clientX, y: e.clientY, target } : null);
    };
    window.addEventListener("contextmenu", onContext);
    return () => window.removeEventListener("contextmenu", onContext);
  }, []);

  const skipInFuture = (t: FolderTarget) => {
    const target = currentTarget();
    if (!target) return;
    const list = readPref<string[]>(excludeKey(target.key), []);
    if (!list.includes(t.path)) writePref(excludeKey(target.key), [...list, t.path]);
    setToast(`${t.name} will be skipped in future scans of ${target.title}`);
  };

  const confirmTrash = async () => {
    if (!trashing?.target.id) return;
    setTrashing({ ...trashing, busy: true, error: null });
    try {
      const s = await api.trash(trashing.target.id);
      setSummaryTracked(s);
      setScanId((n) => n + 1);
      refreshCached();
      setToast(`${trashing.target.name} moved to the ${trashName}. Empty it to get the space back.`);
      setTrashing(null);
    } catch (e) {
      setTrashing({ ...trashing, busy: false, error: String(e) });
    }
  };

  // Copies moved to the Recycle Bin from the Duplicates tab: the backend already took them out of the scan.
  const onDupesMoved = (res: DupeApply) => {
    setSummaryTracked(res.summary);
    refreshCached();
    setToast(`${res.report.moved_files} ${res.report.moved_files === 1 ? "file" : "files"} moved to the ${trashName}. Empty it to get ${bytes(res.report.moved_bytes)} back.`);
  };

  const onPick = (id: string) => {
    setPaletteOpen(false);
    const cut = id.indexOf(":");
    const kind = cut < 0 ? id : id.slice(0, cut);
    const arg = id.slice(cut + 1);
    if (id === "rescan") rescan();
    else if (id === "pick") pickFolder();
    else if (id === "settings") setSettingsOpen(true);
    else if (id === "update") void checkForUpdates("palette");
    else if (id === "all") openTarget(allTarget);
    else if (kind === "view") setView(arg);
    else if (kind === "scan") {
      const d = drives.find((x) => x.root === arg);
      if (d) openTarget(targetForDrive(d));
    } else if (kind === "folder") {
      setView("folders");
      setFocus({ id: Number(arg), nonce: Date.now() });
    }
  };

  const activeKey = phase === "scanning" ? scanning?.key : currentTarget()?.key;
  const current = VIEWS.find((v) => v.id === view) ?? VIEWS[1];

  return (
    <div className={`shell${railOpen ? "" : " rail-closed"}`}>
      {railOpen && (
        <aside className="rail">
          <div className="brand">
            <img className="brand-logo" src={logo} width={26} height={26} alt="" />
            <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Superblock</span>
            <button className="icon-btn" aria-label="Settings" title="Settings" onClick={() => setSettingsOpen(true)}>
              <SettingsIcon />
            </button>
            <button className="icon-btn" aria-label="Hide sidebar" title={`Hide sidebar (${modKey}+B)`} onClick={() => setRailOpen(false)}>
              <PanelLeftIcon />
            </button>
          </div>

          <nav aria-label="Drives">
            <div className="rail-label">Drives</div>
            {realDrives.length > 1 && (
              <RailDrive
                name="All drives"
                meta={plural(realDrives.length, "drive")}
                used={realDrives.reduce((a, d) => a + d.total - d.free, 0)}
                total={realDrives.reduce((a, d) => a + d.total, 0)}
                current={activeKey === ALL_KEY}
                disabled={phase === "scanning"}
                scannedAt={cached[targetKey(ALL_KEY)]?.scanned_at}
                onClick={() => openTarget(allTarget)}
              />
            )}
            {realDrives.map((d) => (
              <RailDrive
                key={d.root}
                name={d.root.length <= 3 ? d.root.slice(0, 2) : d.root}
                label={d.label}
                meta={`${bytes(d.free)} free`}
                used={d.total - d.free}
                total={d.total}
                current={activeKey === d.root}
                disabled={phase === "scanning"}
                scannedAt={cached[targetKey(d.root)]?.scanned_at}
                onClick={() => openTarget(targetForDrive(d))}
              />
            ))}
          </nav>

          <Button label="Scan a folder…" variant="secondary" onClick={pickFolder} isDisabled={phase === "scanning" || !inTauri} />

          <div className="rail-foot">
            <div className="kbd-hint">
              Commands <span><kbd>{modKey}</kbd> <kbd>K</kbd></span>
            </div>
            <div className="kbd-hint">
              Sidebar <span><kbd>{modKey}</kbd> <kbd>B</kbd></span>
            </div>
            {phase === "ready" && (
              <>
                <div className="kbd-hint">
                  Views <span><kbd>1</kbd>–<kbd>{VIEWS.length}</kbd></span>
                </div>
                <div className="kbd-hint">
                  Rescan <kbd>R</kbd>
                </div>
                <div className="kbd-hint">
                  Search <kbd>/</kbd>
                </div>
              </>
            )}
            {phase === "scanning" && (
              <div className="kbd-hint">
                Cancel <kbd>Esc</kbd>
              </div>
            )}
          </div>
        </aside>
      )}

      <main className="main">
        <UpdateBanner scanning={phase === "scanning"} />
        {!railOpen && (
          <button className="icon-btn rail-toggle" aria-label="Show sidebar" title={`Show sidebar (${modKey}+B)`} onClick={() => setRailOpen(true)}>
            <PanelLeftIcon />
          </button>
        )}
        {phase === "home" && (
          <Home drives={drives} onAll={() => openTarget(allTarget)} onDrive={(d) => openTarget(targetForDrive(d))} onPick={pickFolder} error={error} />
        )}
        {phase === "scanning" && <Scanning root={scanning?.title ?? ""} progress={progress} />}
        {phase === "ready" && summary && (
          <>
            <header className="topbar">
              <div className="where">
                <h1 className="root">{summary.roots.length > 1 ? "All drives" : summary.root}</h1>
                <div className="meta num">
                  {ago(summary.scanned_at)} · {duration(summary.duration_ms)} · {plural(summary.files, "file")} · {plural(summary.dirs, "folder")}
                  {summary.excluded.length > 0 && (
                    <>
                      {" · "}
                      <button
                        className="link-btn"
                        style={{ fontSize: "inherit" }}
                        title="Change which folders this target skips"
                        onClick={() => {
                          const t = currentTarget();
                          if (t) setAsking(t);
                        }}
                      >
                        {plural(summary.excluded.length, "folder")} skipped
                      </button>
                    </>
                  )}
                </div>
              </div>
              {Date.now() / 1000 - summary.scanned_at > 900 ? (
                <span className="stale-pill" title="These numbers are from an earlier scan and may be out of date">
                  Results from {ago(summary.scanned_at)}
                  <Button label="Rescan" variant="secondary" size="sm" onClick={rescan} />
                </span>
              ) : (
                <Button label="Rescan" variant="secondary" size="sm" onClick={rescan} />
              )}
            </header>
            <div className="tabs">
              <button
                className="icon-btn"
                aria-pressed={editing}
                aria-label={`Customize ${current.label}`}
                title={`Choose what ${current.label} shows`}
                onClick={() => setEditing((e) => !e)}
              >
                <PencilIcon />
              </button>
              <div className="tabs-scroll">
                <SegmentedControl label="View" value={current.id} onChange={(v) => setView(v)}>
                  {VIEWS.map((v) => (
                    <SegmentedControlItem key={v.id} value={v.id} label={v.label} />
                  ))}
                </SegmentedControl>
              </div>
              <DetailsToggle />
            </div>
            <div className="view" key={current.id}>
              {editing && <Customize tab={current.id} title={current.label} defs={current.widgets} onClose={() => setEditing(false)} />}
              {current.id === "overview" && <Overview summary={summary} onGo={(t) => setView(t)} />}
              {current.id === "folders" && (
                <Folders summary={summary} scanId={scanId} focus={focus} searchNonce={searchNonce} rankInside={rankInside} />
              )}
              {current.id === "types" && <Types summary={summary} scanId={scanId} />}
              {current.id === "age" && <Age summary={summary} scanId={scanId} />}
              {current.id === "growth" && <GrowthView growth={growth} onRescan={rescan} />}
              {current.id === "duplicates" && <Duplicates summary={summary} scanId={scanId} onMoved={onDupesMoved} />}
            </div>
          </>
        )}
      </main>

      {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} />}
      <Palette isOpen={paletteOpen} onOpenChange={setPaletteOpen} views={VIEWS} drives={realDrives} hasScan={phase === "ready"} scanned={scannedKeys} onPick={onPick} />
      {asking && <ScanDialog target={asking} drives={drives} onClose={() => setAsking(null)} onConfirm={(_, ex) => startScan(asking, ex)} />}
      {menu && (
        <FolderMenu
          at={{ x: menu.x, y: menu.y }}
          target={menu.target}
          onClose={() => setMenu(null)}
          onRankInside={(t) => {
            setView("folders");
            setRankInside({ id: t.id!, name: t.name, nonce: Date.now() });
          }}
          onSkip={skipInFuture}
          onTrash={(t) => setTrashing({ target: t, busy: false, error: null })}
        />
      )}
      {trashing && (
        <TrashDialog target={trashing.target} busy={trashing.busy} error={trashing.error} onCancel={() => setTrashing(null)} onConfirm={confirmTrash} />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

function DetailsToggle() {
  const { level, setLevel } = useUi();
  return (
    <div style={{ flex: "none" }} title={level === "all" ? "Showing every chart and number" : "Showing the essentials. Switch to All for every chart and number."}>
      <SegmentedControl label="Details" size="sm" value={level} onChange={(v) => setLevel(v as DetailLevel)}>
        <SegmentedControlItem value="essentials" label="Essentials" />
        <SegmentedControlItem value="all" label="All" />
      </SegmentedControl>
    </div>
  );
}

function RailDrive({
  name,
  label,
  meta,
  used,
  total,
  current,
  disabled,
  scannedAt,
  onClick,
}: {
  name: string;
  label?: string;
  meta: string;
  used: number;
  total: number;
  current: boolean;
  disabled: boolean;
  /** Set when this target was scanned since the app started: it opens without scanning. */
  scannedAt?: number;
  onClick: () => void;
}) {
  const share = total ? used / total : 0;
  return (
    <button
      className="drive"
      aria-current={current}
      disabled={disabled}
      onClick={onClick}
      title={scannedAt ? `Scanned ${ago(scannedAt)}. Opens without scanning again` : `Scan ${name}`}
    >
      <span className="drive-name" title={label ? `${name} ${label}` : name}>
        {scannedAt != null && (
          <>
            <i className="scanned-dot" aria-hidden="true" />
            <span className="visually-hidden">Scanned. </span>
          </>
        )}
        {name} {label && <span className="muted">{label}</span>}
      </span>
      <span className="drive-meta num">{meta}</span>
      <span className={`meter${share > 0.9 ? " warn" : ""}`} role="progressbar" aria-label={`${name} used space`} aria-valuenow={Math.round(Math.min(1, share) * 100)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${Math.min(100, share * 100)}%` }} aria-hidden="true" />
      </span>
    </button>
  );
}
