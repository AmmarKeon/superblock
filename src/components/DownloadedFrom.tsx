import { useEffect, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Dialog } from "@astryxdesign/core/Dialog";
import { api, onSourcePass, type SourceFile, type SourceList, type SourceProgress, type SourceStat } from "../lib/api";
import { ago, bytes, int, plural } from "../lib/format";
import { sourceLabel, useSourcesOn } from "../lib/sources";
import { XIcon } from "../lib/icons";
import { Dish } from "@lucasmarkes/hairline/react";
import { fileAttrs } from "./FolderMenu";
import { Art } from "./Art";

const bar = (v: number, max: number) => `${Math.max(1, (v / (max || 1)) * 100)}%`;

/** Where a folder's downloads came from. Hidden until the user turns on "Find where downloads came from". */
export function DownloadedFrom({ folderId, scanId }: { folderId: number; scanId: number }) {
  const on = useSourcesOn();
  const [list, setList] = useState<SourceList | null>(null);
  const [site, setSite] = useState<SourceStat | null>(null);
  const [all, setAll] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!on) return setList(null);
    let live = true;
    api
      .sourcesForFolder(folderId)
      .then((l) => live && setList(l))
      .catch(() => live && setList(null));
    return () => {
      live = false;
    };
  }, [on, folderId, scanId, tick]);
  // A finished whole-scan pass fills in what this folder showed only partly.
  useEffect(() => (on ? onSourcePass({ progress: () => {}, done: () => setTick((t) => t + 1) }) : undefined), [on]);

  if (!on) return null;
  const max = list?.rows[0]?.bytes ?? 1;
  return (
    <div>
      <h3 className="sub-h">
        Downloaded from {list && list.matched > 0 && <span className="num faint">{plural(list.matched, "site")}</span>}
      </h3>
      {!list ? (
        <div className="skel" style={{ height: 60 }} />
      ) : list.rows.length === 0 ? (
        <p className="panel-sub">{list.checked_files > 0 ? "No download sources recorded for these files." : "No files here, or nothing recorded about where they came from."}</p>
      ) : (
        <div className="kids">
          {list.rows.map((s) => (
            <button key={`${s.kind}:${s.domain}`} className="kid" onClick={() => setSite(s)} title={s.hosts.length ? s.hosts.join(", ") : undefined}>
              <span className="n"><bdi dir="auto">{sourceLabel(s)}</bdi></span>
              <span className="v">{bytes(s.bytes)}</span>
              <span className="b" style={{ width: bar(s.bytes, max) }} />
            </button>
          ))}
        </div>
      )}
      {list && list.unknown_files > 0 && (
        <p className="panel-sub">
          <span className="num">{plural(list.unknown_files, "file")}</span> ({bytes(list.unknown_bytes)}): Unknown source
          {list.capped && ". Only the first files of a big folder were read"}
        </p>
      )}
      <div className="actions" style={{ marginTop: 6 }}>
        <Button label="All download sources" variant="secondary" size="sm" onClick={() => setAll(true)} />
      </div>
      {all && <SitesDialog onClose={() => setAll(false)} />}
      {site && !all && <SitesDialog within={folderId} first={site} onClose={() => setSite(null)} />}
    </div>
  );
}

/** Every download source in the scan (or inside one folder), and the files behind each. */
function SitesDialog({ within, first, onClose }: { within?: number; first?: SourceStat; onClose: () => void }) {
  const [list, setList] = useState<SourceList | null>(null);
  const [site, setSite] = useState<SourceStat | null>(first ?? null);
  const [progress, setProgress] = useState<SourceProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);

  const load = () =>
    api
      .sources(within, 500)
      .then((l) => {
        setList(l);
        setRunning(l.pass === "running");
      })
      .catch(() => setList(null));
  useEffect(() => {
    void load();
    return onSourcePass({
      progress: (p) => {
        setProgress(p);
        const now = Date.now();
        if (now - last.current > 1000) {
          last.current = now;
          void load();
        }
      },
      done: (p) => {
        setProgress(p);
        setRunning(false);
        void load();
      },
    });
  }, [within]);

  const start = () => {
    setError(null);
    setProgress(null);
    setRunning(true);
    api.startSourceScan().catch((e) => {
      setRunning(false);
      setError(String(e));
    });
  };
  const max = list?.rows[0]?.bytes ?? 1;
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={620} purpose="form" aria-label="Download sources">
      <div className="settings">
        <div className="settings-head">
          <h2 className="dialog-title">{site ? sourceLabel(site) : "Download sources"}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <XIcon />
          </button>
        </div>
        {site ? (
          <SiteFiles site={site} within={within} onBack={() => (first ? onClose() : setSite(null))} />
        ) : (
          <>
            <p className="panel-sub">
              Sites your downloads came from, by size. This reads the note your system keeps on each file about where it came from, not the file itself. It never leaves this computer.
            </p>
            {within == null && (
              <div className="actions" style={{ alignItems: "center" }}>
                {running ? (
                  <Button label="Cancel" variant="secondary" size="sm" onClick={() => void api.cancelSourceScan()} />
                ) : (
                  <Button label={list?.pass === "done" ? "Check again" : "Find download sources in the whole scan"} variant="primary" size="sm" onClick={start} />
                )}
                {running && progress && (
                  <span className="muted num">
                    Checked {int(progress.files_checked)} files in {int(progress.folders_done)} of {int(progress.folders_total)} folders, {int(progress.found)} with a source
                  </span>
                )}
                {!running && list?.pass === "cancelled" && <span className="muted">Stopped. Showing what was found so far.</span>}
                {!running && list?.pass === "done" && <span className="muted num">Checked {int(list.checked_files)} files in {plural(list.folders_read, "folder")}.</span>}
              </div>
            )}
            {error && <div className="error-line">{error}</div>}
            {!list ? (
              <div className="skel" style={{ height: 120 }} />
            ) : list.rows.length === 0 ? (
              <div className="state-box">
                <Art figure={Dish} width={110} label="A satellite dish" plate="var(--raised)" />
                <span className="muted">Nothing found yet. {within == null ? "Run the search above, or open a folder to read just its files." : ""}</span>
              </div>
            ) : (
              <div className="kids" style={{ maxHeight: 360 }}>
                {list.rows.map((s) => (
                  <button key={`${s.kind}:${s.domain}`} className="kid" onClick={() => setSite(s)} title={s.hosts.length ? s.hosts.join(", ") : undefined}>
                    <span className="n"><bdi dir="auto">{sourceLabel(s)}</bdi> <span className="num faint">{plural(s.files, "file")}</span></span>
                    <span className="v">{bytes(s.bytes)}</span>
                    <span className="b" style={{ width: bar(s.bytes, max) }} />
                  </button>
                ))}
              </div>
            )}
            {list && list.unknown_files > 0 && (
              <p className="panel-sub num">
                {plural(list.unknown_files, "file")} ({bytes(list.unknown_bytes)}): Unknown source
              </p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

function SiteFiles({ site, within, onBack }: { site: SourceStat; within?: number; onBack: () => void }) {
  const [files, setFiles] = useState<SourceFile[] | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api
      .sourceFiles(site.domain, site.kind, within, 300)
      .then((f) => live && setFiles(f))
      .catch(() => live && setFiles([]));
    return () => {
      live = false;
    };
  }, [site, within]);
  const copy = async (f: SourceFile) => {
    const addr = await api.sourceAddress(f.folder, f.name).catch(() => null);
    if (!addr) return;
    try {
      await navigator.clipboard.writeText(addr);
      setCopied(`${f.folder}/${f.name}`);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <>
      <div className="actions">
        <Button label="Back" variant="secondary" size="sm" onClick={onBack} />
      </div>
      <p className="panel-sub num">
        {plural(site.files, "file")}, {bytes(site.bytes)}, in {plural(site.folders, "folder")}
        {site.hosts.length > 0 && <> · {site.hosts.join(", ")}</>}
      </p>
      {!files ? (
        <div className="skel" style={{ height: 120 }} />
      ) : (
        <div className="kids" style={{ maxHeight: 380 }}>
          {files.map((f) => {
            const sep = f.folder_path.includes("\\") ? "\\" : "/";
            const fullPath = f.folder_path.endsWith(sep) ? `${f.folder_path}${f.name}` : `${f.folder_path}${sep}${f.name}`;
            return (
              <div key={`${f.folder}/${f.name}`} className="kid" style={{ cursor: "default" }} {...fileAttrs({ path: fullPath, name: f.name }, bytes(f.size))}>
                <span className="n" title={fullPath}><bdi dir="auto">{f.name}</bdi></span>
                <span className="v">{bytes(f.size)}</span>
                <span className="faint" style={{ gridColumn: "1 / -1", fontSize: 12, display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span className="n" title={f.folder_path}><bdi dir="auto">{f.folder_path}</bdi> · {ago(f.mtime)}</span>
                  {f.address && <button className="link-btn" onClick={() => void copy(f)}>{copied === `${f.folder}/${f.name}` ? "Copied" : "Copy download address"}</button>}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
