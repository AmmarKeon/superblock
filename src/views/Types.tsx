import { useState } from "react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import type { Summary } from "../lib/api";
import { bytes, compact, int, pct, plural } from "../lib/format";
import { CATS } from "../lib/palette";
import { useShownLevel, useUi, type WidgetDef } from "../lib/ui";
import { HBars } from "../charts/HBars";
import { ExtScatter } from "../charts/svg";
import { CatLegend } from "../components/ToggleLegend";

export const TYPES_WIDGETS: WidgetDef[] = [
  { id: "categories", label: "By category", group: "Charts" },
  { id: "scatter", label: "Extensions: count against size", group: "Charts" },
  { id: "table", label: "Top extensions", group: "Tables" },
];

/** Widgets shown in Essentials mode. The scatter plot stays under All. */
const TYPES_ESSENTIALS = ["categories", "table"];

export function Types({ summary: s }: { summary: Summary; scanId: number }) {
  const shown = useShownLevel("types", TYPES_ESSENTIALS);
  const { hiddenCats } = useUi();
  const [by, setBy] = useState<"bytes" | "files">("bytes");
  const visible = (cat: number) => !hiddenCats.includes(cat);
  const order = CATS.map((c, i) => ({ ...c, i, bytes: s.cats[i], files: s.cat_files[i] }))
    .filter((c) => (c.bytes > 0 || c.files > 0) && visible(c.i))
    .sort((a, b) => (by === "bytes" ? b.bytes - a.bytes : b.files - a.files));
  const shownBytes = order.reduce((a, c) => a + c.bytes, 0);
  const shownFiles = order.reduce((a, c) => a + c.files, 0);
  const exts = s.exts.filter((e) => visible(e.cat));
  const wide = shown("categories") && shown("scatter");

  return (
    <div className="grid">
      {shown("categories") && (
        <section className={`panel ${wide ? "span-5" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>By category</h2>
              <p className="panel-sub">Every file belongs to one category by its extension. Switch between size and count to spot swarms of tiny files.</p>
            </div>
            <SegmentedControl label="Measure" size="sm" value={by} onChange={(v) => setBy(v as "bytes" | "files")}>
              <SegmentedControlItem value="bytes" label="Size" />
              <SegmentedControlItem value="files" label="Count" />
            </SegmentedControl>
          </div>
          <div className="head-figs num" style={{ marginBottom: 14 }}>
            <span>
              <b>{bytes(shownBytes)}</b> shown
            </span>
            <span>
              <b>{compact(shownFiles)}</b> files
            </span>
            <span>
              <b>{shownFiles ? bytes(shownBytes / shownFiles) : "–"}</b> average
            </span>
          </div>
          <HBars
            items={order.map((c) => ({
              key: c.name,
              label: c.name,
              value: by === "bytes" ? c.bytes : c.files,
              color: c.color,
              display: by === "bytes" ? bytes(c.bytes) : compact(c.files),
              tip: {
                title: c.name,
                rows: [
                  ["Size", bytes(c.bytes)],
                  ["Files", int(c.files)],
                  ["Average file", bytes(c.bytes / Math.max(1, c.files))],
                  ["Of shown", pct(c.bytes, shownBytes)],
                ],
              },
            }))}
          />
          <CatLegend present={(i) => s.cats[i] > 0 || s.cat_files[i] > 0} />
        </section>
      )}

      {shown("scatter") && (
        <section className={`panel ${wide ? "span-7" : "span-12"}`}>
          <div className="panel-head">
            <div>
              <h2>Extensions: count against size</h2>
              <p className="panel-sub">Top-left means a few huge files; bottom-right means swarms of tiny ones. Diagonal lines mark equal average file size.</p>
            </div>
            <div className="head-figs num">
              <span>
                <b>{plural(s.ext_count, "extension")}</b>
              </span>
            </div>
          </div>
          <ExtScatter exts={exts} />
        </section>
      )}

      {shown("table") && (
        <section className="panel span-12">
          <div className="panel-head">
            <div>
              <h2>Top extensions</h2>
              <p className="panel-sub">The biggest extensions by bytes, after hiding switched-off categories.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <caption className="visually-hidden">Biggest file extensions by total size</caption>
              <thead>
                <tr>
                  <th scope="col">Extension</th>
                  <th scope="col" style={{ textAlign: "left" }}>Category</th>
                  <th scope="col">Size</th>
                  <th scope="col">Share</th>
                  <th scope="col">Files</th>
                  <th scope="col">Average file</th>
                </tr>
              </thead>
              <tbody>
                {exts.slice(0, 40).map((e) => (
                  <tr key={e.ext}>
                    <td style={{ maxWidth: "24ch", overflow: "hidden", textOverflow: "ellipsis" }} title={e.ext ? `.${e.ext}` : "No extension"}>{e.ext ? `.${e.ext}` : <span className="faint">none</span>}</td>
                    <td style={{ textAlign: "left" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <i className="swatch" style={{ background: CATS[e.cat].color }} />
                        {CATS[e.cat].name}
                      </span>
                    </td>
                    <td>{bytes(e.bytes)}</td>
                    <td className="muted">{pct(e.bytes, s.total)}</td>
                    <td>{int(e.count)}</td>
                    <td className="muted">{bytes(e.bytes / Math.max(1, e.count))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
