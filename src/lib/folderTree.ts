import type { FileItem, FolderFiles, FolderRow } from "./api";

/** Initial number of files shown inline when expanding a folder's files. */
export const INLINE_FILE_PAGE = 25;
/** Step size when clicking "Show more files". */
export const INLINE_FILE_STEP = 100;

export type FolderLoad = {
  rows?: FolderRow[];
  loading?: boolean;
  error?: string;
};

export type FileLoad = {
  data?: FolderFiles;
  shown: number;
  loading?: boolean;
  error?: string;
};

export type TreeItem =
  | {
      kind: "folder";
      rowKey: string;
      parentRowKey: string | null;
      folder: FolderRow;
      depth: number;
      scaleMax: number;
      shareBase: number;
      canExpand: boolean;
      expanded: boolean;
    }
  | {
      kind: "files-group";
      rowKey: string;
      parentRowKey: string | null;
      folder: FolderRow;
      depth: number;
      bytes: number;
      count: number;
      scaleMax: number;
      shareBase: number;
      expanded: boolean;
    }
  | {
      kind: "file";
      rowKey: string;
      parentRowKey: string;
      folderId: number;
      file: FileItem;
      depth: number;
      scaleMax: number;
      shareBase: number;
    }
  | {
      kind: "status";
      rowKey: string;
      parentRowKey: string;
      folderId: number;
      depth: number;
      status: "loading" | "error" | "more";
      remaining?: number;
      message?: string;
      target: "children" | "files";
    };

export type FlattenInput = {
  /** True in Browse mode without an active search (root rows are direct children of cwd). */
  isBrowseRoot: boolean;
  cwd: number;
  cwdFolder: FolderRow | null;
  rootRows: FolderRow[];
  /** Denominator for top-level `%` shares (cwd size/files in Browse, scan total/files in ranked views). */
  rootShareBase: number;
  /** True when ranking by file count rather than bytes. */
  counting: boolean;
  /** True when loose-file rows can be sorted inline by size or file count. */
  showLoose: boolean;
  /** Expanded rowKeys (`f:<id>`, `f:<p>/f:<id>`, `g:<id>`, etc.). */
  expanded: ReadonlySet<string>;
  childrenCache: ReadonlyMap<number, FolderLoad>;
  filesCache: ReadonlyMap<number, FileLoad>;
};

export const folderKey = (id: number, parentRowKey: string | null = null) =>
  parentRowKey ? `${parentRowKey}/f:${id}` : `f:${id}`;

export const filesGroupKey = (id: number, parentRowKey: string | null = null) =>
  parentRowKey ? `${parentRowKey}/g:${id}` : `g:${id}`;

export const fileKey = (parentRowKey: string, path: string) => `${parentRowKey}/file:${path}`;

/** Extracts the folder ID from a folder rowKey (`f:12` or `f:4/f:12`). */
export function folderIdFromKey(rowKey: string): number | null {
  const m = /(?:^|\/)f:(\d+)$/.exec(rowKey);
  return m ? Number(m[1]) : null;
}

/**
 * Flattens the visible portion of the folder tree into a single ordered list.
 * Works identically in Browse mode and in ranked views (Hotspots, By type, All folders, Search):
 * every folder can expand in place into its subfolders and files, with path-scoped row keys
 * so a folder appearing both at top level and nested under an ancestor never collides.
 */
export function flattenTree(input: FlattenInput): TreeItem[] {
  const out: TreeItem[] = [];
  const { isBrowseRoot, cwd, cwdFolder, rootRows, rootShareBase, counting, showLoose, expanded, childrenCache, filesCache } = input;

  const pushFiles = (folder: FolderRow, parentRowKey: string, depth: number) => {
    const load = filesCache.get(folder.id);
    if (!load || (load.loading && !load.data)) {
      out.push({
        kind: "status",
        rowKey: `s:${parentRowKey}:loading`,
        parentRowKey,
        folderId: folder.id,
        depth,
        status: "loading",
        target: "files",
      });
      return;
    }
    if (load.error && !load.data) {
      out.push({
        kind: "status",
        rowKey: `s:${parentRowKey}:error`,
        parentRowKey,
        folderId: folder.id,
        depth,
        status: "error",
        message: load.error,
        target: "files",
      });
      return;
    }
    const data = load.data;
    if (!data || data.files.length === 0) return;
    const shown = Math.min(load.shown, data.files.length);
    const scaleMax = Math.max(data.files[0]?.size ?? 0, 1);
    const shareBase = Math.max(folder.size, data.total_bytes, 1);
    for (let i = 0; i < shown; i++) {
      const f = data.files[i];
      out.push({
        kind: "file",
        rowKey: fileKey(parentRowKey, f.path),
        parentRowKey,
        folderId: folder.id,
        file: f,
        depth,
        scaleMax,
        shareBase,
      });
    }
    const remaining = data.total_files - shown;
    if (remaining > 0) {
      out.push({
        kind: "status",
        rowKey: `s:${parentRowKey}:more`,
        parentRowKey,
        folderId: folder.id,
        depth,
        status: "more",
        remaining,
        target: "files",
      });
    }
  };

  const pushLevel = (
    parentFolder: FolderRow | null,
    parentRowKey: string | null,
    kids: FolderRow[],
    depth: number,
  ) => {
    const allowLooseAtLevel = depth > 0 || isBrowseRoot;
    const looseValue =
      allowLooseAtLevel && showLoose && parentFolder && parentFolder.own_files > 0
        ? counting
          ? parentFolder.own_files
          : parentFolder.own_size
        : 0;
    const hasLooseRow = looseValue > 0 && (kids.length > 0 || parentRowKey === null);
    const scaleMax = Math.max(kids[0]?.key ?? 0, hasLooseRow ? looseValue : 0, 1);
    const shareBase =
      depth === 0
        ? Math.max(rootShareBase, 1)
        : parentFolder
          ? Math.max(counting ? parentFolder.files : parentFolder.key || parentFolder.size, 1)
          : Math.max(scaleMax, 1);

    let looseInserted = false;
    const emitLoose = () => {
      if (!parentFolder || !hasLooseRow || looseInserted) return;
      looseInserted = true;
      const gKey = filesGroupKey(parentFolder.id, parentRowKey);
      const isOpen = expanded.has(gKey);
      out.push({
        kind: "files-group",
        rowKey: gKey,
        parentRowKey,
        folder: parentFolder,
        depth,
        bytes: parentFolder.own_size,
        count: parentFolder.own_files,
        scaleMax,
        shareBase,
        expanded: isOpen,
      });
      if (isOpen) {
        pushFiles(parentFolder, gKey, depth + 1);
      }
    };

    for (let idx = 0; idx < kids.length; idx++) {
      const f = kids[idx];
      if (hasLooseRow && !looseInserted && f.key < looseValue) {
        emitLoose();
      }
      const fKey = folderKey(f.id, parentRowKey);
      const canExpand = f.children > 0 || f.own_files > 0;
      const isOpen = canExpand && expanded.has(fKey);
      out.push({
        kind: "folder",
        rowKey: fKey,
        parentRowKey,
        folder: f,
        depth,
        scaleMax,
        shareBase,
        canExpand,
        expanded: isOpen,
      });
      if (!isOpen) continue;

      if (f.children === 0) {
        // Leaf folder: expand directly into its files without an extra wrapper row.
        pushFiles(f, fKey, depth + 1);
      } else {
        const load = childrenCache.get(f.id);
        if (!load || (load.loading && !load.rows)) {
          out.push({
            kind: "status",
            rowKey: `s:${fKey}:loading`,
            parentRowKey: fKey,
            folderId: f.id,
            depth: depth + 1,
            status: "loading",
            target: "children",
          });
        } else if (load.error && !load.rows) {
          out.push({
            kind: "status",
            rowKey: `s:${fKey}:error`,
            parentRowKey: fKey,
            folderId: f.id,
            depth: depth + 1,
            status: "error",
            message: load.error,
            target: "children",
          });
        } else {
          pushLevel(f, fKey, load.rows ?? [], depth + 1);
        }
      }
    }

    if (hasLooseRow && !looseInserted) {
      emitLoose();
    }
  };

  // If zoomed into a leaf folder in Browse mode (no subfolders, only loose files), show its files directly.
  if (isBrowseRoot && rootRows.length === 0 && cwd !== 0 && cwdFolder && cwdFolder.children === 0 && cwdFolder.own_files > 0) {
    pushFiles(cwdFolder, folderKey(cwdFolder.id), 0);
  } else {
    pushLevel(isBrowseRoot ? cwdFolder : null, null, rootRows, 0);
  }
  return out;
}

/**
 * Pure age-bucket index (0..5) for a file's mtime, matching the engine's buckets
 * so file bars colour accurately under Colour by = Age.
 */
export function fileAgeBucket(mtime: number, nowSec = Date.now() / 1000): number {
  if (!mtime) return 5;
  const days = (nowSec - mtime) / 86_400;
  if (days < 7) return 0;
  if (days < 30) return 1;
  if (days < 182) return 2;
  if (days < 365) return 3;
  if (days < 365 * 3) return 4;
  return 5;
}
