import { useMemo } from "react";
import { CommandPalette } from "@astryxdesign/core/CommandPalette";
import { api, type Drive } from "./lib/api";
import { bytes } from "./lib/format";

type Item = { id: string; label: string; auxiliaryData: { group: string; hint?: string; path?: string } };

/** Ctrl+K launcher: jump to a view, scan a drive, or find any folder by name. */
export function Palette({
  isOpen,
  onOpenChange,
  views,
  drives,
  hasScan,
  onPick,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  views: readonly { id: string; label: string }[];
  drives: Drive[];
  hasScan: boolean;
  onPick: (id: string) => void;
}) {
  const commands = useMemo<Item[]>(() => {
    const out: Item[] = [];
    if (hasScan) {
      views.forEach((v, i) => out.push({ id: `view:${v.id}`, label: v.label, auxiliaryData: { group: "Go to", hint: String(i + 1) } }));
      out.push({ id: "rescan", label: "Rescan", auxiliaryData: { group: "Scan", hint: "R" } });
    }
    if (drives.length > 1) out.push({ id: "all", label: "Scan all drives", auxiliaryData: { group: "Scan" } });
    drives.forEach((d) =>
      out.push({ id: `scan:${d.root}`, label: `Scan ${d.root.slice(0, 2)}${d.label ? ` ${d.label}` : ""}`, auxiliaryData: { group: "Scan" } }),
    );
    out.push({ id: "pick", label: "Scan a folder…", auxiliaryData: { group: "Scan" } });
    return out;
  }, [views, drives, hasScan]);

  const searchSource = useMemo(
    () => ({
      bootstrap: () => commands,
      search: async (query: string): Promise<Item[]> => {
        const q = query.trim().toLowerCase();
        const matches = commands.filter((c) => c.label.toLowerCase().includes(q));
        if (!hasScan || q.length < 2) return matches;
        const r = await api.top({ mode: "total", sort: "size", search: q, limit: 8, min_depth: 1 });
        return [
          ...matches,
          ...r.rows.map((f) => ({
            id: `folder:${f.id}`,
            label: f.name,
            auxiliaryData: { group: "Folders", hint: bytes(f.size), path: f.path },
          })),
        ];
      },
    }),
    [commands, hasScan],
  );

  return (
    <CommandPalette<Item>
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      searchSource={searchSource}
      label="Commands and folders"
      value=""
      onValueChange={(id) => id && onPick(id)}
      renderItem={(item) => (
        <span className="pal-item">
          <span className="pal-main">
            <span>{item.label}</span>
            {item.auxiliaryData.path && <span className="pal-path">{item.auxiliaryData.path}</span>}
          </span>
          {item.auxiliaryData.hint && <span className="pal-hint num">{item.auxiliaryData.hint}</span>}
        </span>
      )}
      emptySearchText="No commands or folders match"
    />
  );
}
