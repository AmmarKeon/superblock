import { useEffect } from "react";
import { Button } from "@astryxdesign/core/Button";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { inTauri, type Detail, type FolderRow, type UsedSource } from "../lib/api";
import { ago, bytes, int, pct, plural } from "../lib/format";
import { AGES, CATS } from "../lib/palette";
import { fileManager, useShown, useUi } from "../lib/ui";
import { openedUsable, reasonText, sourceFor } from "../lib/opened";
import type { FileLoad } from "../lib/folderTree";
import { SegBar, type Seg } from "../charts/SegBar";
import { fileAttrs, folderAttrs } from "./FolderMenu";
import { DownloadedFrom } from "./DownloadedFrom";

export function catSegs(f: FolderRow, hidden: number[]): Seg[] {
  return CATS.map((c, i) => ({
    value: hidden.includes(i) ? 0 : f.cat[i],
    color: c.color,
    tip: { title: c.name, rows: [["Size", bytes(f.cat[i])], ["Share", pct(f.cat[i], f.size)]] },
  }));
}

export function ageSegs(f: FolderRow, opened = false): Seg[] {
  const by = opened ? f.used_age : f.age;
  return AGES.map((a, i) => ({
    value: by[i],
    color: a.color,
    tip: { title: `${opened ? "Last opened" : "Last modified"} ${a.name.toLowerCase()}`, rows: [["Size", bytes(by[i])], ["Share", pct(by[i], f.size)]] },
  }));
}

const DETAIL_FILES_MAX = 10;

export function FolderDetail({
  detail,
  total,
  sources,
  scanId,
  files,
  onLoadFiles,
  onSelect,
  onRankInside,
  canEnter,
}: {
  detail: Detail | null;
  total: number;
  sources: UsedSource[];
  scanId: number;
  files?: FileLoad;
  onLoadFiles: (id: number) => void;
  onSelect: (id: number) => void;
  onRankInside: (d: Detail) => void;
  canEnter: boolean;
}) {
  const shown = useShown("folders");
  const { hiddenCats } = useUi();
  const showFiles = shown("d-files");
  const folderId = detail?.folder.id ?? null;
  const ownFiles = detail?.folder.own_files ?? 0;

  useEffect(() => {
    if (folderId != null && ownFiles > 0 && showFiles) {
      onLoadFiles(folderId);
    }
  }, [folderId, ownFiles, showFiles, onLoadFiles]);

  if (!detail)
    return (
      <aside className="panel detail" aria-busy="true">
        <div className="skel" style={{ height: 44 }} />
        <div className="skel" style={{ height: 96 }} />
        <div className="skel" style={{ height: 40 }} />
        <div className="skel" style={{ height: 40 }} />
        <div className="skel" style={{ height: 180 }} />
      </aside>
    );

  const f = detail.folder;
  const kidMax = detail.children[0]?.size || 1;
  const fileList = files?.data?.files.slice(0, DETAIL_FILES_MAX) ?? [];
  const fileMax = fileList[0]?.size || 1;
  const old = f.age[4] + f.age[5];
  const unchanged = f.newest > 0 && Date.now() / 1000 - f.newest > 365 * 86400;
  const opened = openedUsable(sources, f.path);
  const unopened = opened && f.newest_used > 0 && Date.now() / 1000 - f.newest_used > 365 * 86400;
  const source = sourceFor(sources, f.path);
  const topCats = CATS.map((c, i) => ({ ...c, i, v: f.cat[i] }))
    .filter((c) => c.v > 0 && !hiddenCats.includes(c.i))
    .sort((a, b) => b.v - a.v)
    .slice(0, 4);

  return (
    <aside className="panel detail" aria-label="Folder details" {...folderAttrs(f, bytes(f.size))}>
      <div>
        <nav className="crumbs" aria-label="Path">
          {detail.crumbs.map((c, i) => (
            <span key={c.id}>
              {i > 0 && <span aria-hidden="true">› </span>}
              <button onClick={() => onSelect(c.id)} title={c.name}><bdi dir="auto">{c.name.replace(/[\\/]$/, "") || c.name}</bdi></button>
            </span>
          ))}
        </nav>
        <div className="detail-title"><bdi dir="auto">{f.name}</bdi></div>
      </div>

      {shown("d-figures") && (
        <div className="mini-figs">
          <div>
            <div className="value">{bytes(f.size)}</div>
            <div className="label">{pct(f.size, total)} of scan</div>
          </div>
          <div>
            <div className="value">{int(f.files)}</div>
            <div className="label">{f.files === 1 ? "file" : "files"}</div>
          </div>
          <div>
            <div className="value">{int(f.dirs)}</div>
            <div className="label">{f.dirs === 1 ? "subfolder" : "subfolders"}</div>
          </div>
          <div>
            <div className="value">{bytes(f.own_size)}</div>
            <div className="label">directly inside</div>
          </div>
          <div title="Bytes in files last changed over a year ago">
            <div className="value">{bytes(old)}</div>
            <div className="label">in old files</div>
          </div>
          <div title="The most recent change to any file anywhere inside this folder">
            <div className="value" style={{ fontSize: 15 }}>
              {f.newest ? ago(f.newest) : "never"}
            </div>
            <div className="label">{unchanged ? "last change inside · not changed in a year" : "last change inside"}</div>
          </div>
          {opened && (
            <div title={source ? `${reasonText(source)}${source.kind === "partial" ? ` From ${pct(source.coverage, 1)} of files.` : ""}` : "Newest open of any file inside this folder"}>
              <div className="value" style={{ fontSize: 15 }}>
                {f.newest_used ? ago(f.newest_used) : "never"}
              </div>
              <div className="label">
                {unopened ? "not opened in a year" : "last opened"}
                {source?.kind === "partial" && <> · from {pct(source.coverage, 1)} of files</>}
              </div>
            </div>
          )}
        </div>
      )}

      {shown("d-type") && (
        <div>
          <h3 className="sub-h">File types in this folder</h3>
          <SegBar segs={catSegs(f, hiddenCats)} height={14} />
          <div className="legend">
            {topCats.map((c) => (
              <span key={c.name}>
                <i className="swatch" style={{ background: c.color }} aria-hidden="true" />
                {c.name} <span className="num faint">{pct(c.v, f.size)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {shown("d-age") && (
        <div>
          <h3 className="sub-h">Last modified in this folder</h3>
          <SegBar segs={ageSegs(f)} height={14} />
          <div className="legend">
            {AGES.map((a, i) =>
              f.age[i] / (f.size || 1) >= 0.05 ? (
                <span key={a.name}>
                  <i className="swatch" style={{ background: a.color }} aria-hidden="true" />
                  {a.short} <span className="num faint">{pct(f.age[i], f.size)}</span>
                </span>
              ) : null,
            )}
          </div>
        </div>
      )}

      {shown("d-children") && detail.children.length > 0 && (
        <div>
          <h3 className="sub-h">
            Subfolders <span className="num faint">{plural(f.children, "subfolder")}</span>
          </h3>
          <div className="kids">
            {detail.children.map((k) => (
              <button key={k.id} className="kid" onClick={() => onSelect(k.id)} title={k.path} {...folderAttrs(k, bytes(k.size))}>
                <span className="n"><bdi dir="auto">{k.name}</bdi></span>
                <span className="v">{bytes(k.size)}</span>
                <span className="b" style={{ width: `${Math.max(1, (k.size / kidMax) * 100)}%` }} />
              </button>
            ))}
          </div>
        </div>
      )}

      {showFiles && f.own_files > 0 && (
        <div>
          <h3 className="sub-h">
            Files directly inside <span className="num faint">{plural(files?.data?.total_files ?? f.own_files, "file")}</span>
          </h3>
          {files?.loading && !files.data ? (
            <div className="skel" style={{ height: 72 }} />
          ) : files?.error && !files.data ? (
            <p className="panel-sub">{files.error}</p>
          ) : fileList.length > 0 ? (
            <div className="kids">
              {fileList.map((file) => (
                <button
                  key={file.path}
                  className="kid kid-file"
                  onClick={() => inTauri && void revealItemInDir(file.path).catch(() => {})}
                  title={`${file.path}${file.mtime ? `\nModified ${ago(file.mtime)}` : ""}${inTauri ? `\nClick to show in ${fileManager}` : ""}`}
                  {...fileAttrs(file, bytes(file.size))}
                >
                  <span className="n">
                    <i className="file-dot" style={{ background: CATS[file.cat]?.color ?? CATS[8].color }} aria-hidden="true" />
                    <bdi dir="auto">{file.name}</bdi>
                    {file.cloud && <span className="faint"> · cloud</span>}
                  </span>
                  <span className="v">{bytes(file.size)}</span>
                  <span className="b" style={{ width: `${Math.max(1, (file.size / fileMax) * 100)}%`, background: CATS[file.cat]?.color ?? CATS[8].color }} />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )}

      <DownloadedFrom folderId={f.id} scanId={scanId} />

      <div className="actions">
        {inTauri && <Button label={`Show in ${fileManager}`} variant="primary" size="sm" onClick={() => void revealItemInDir(f.path).catch(() => {})} />}
        {(f.children > 0 || f.own_files > 0) && canEnter && <Button label="Open here" variant="secondary" size="sm" onClick={() => onRankInside(detail)} />}
      </div>
    </aside>
  );
}
