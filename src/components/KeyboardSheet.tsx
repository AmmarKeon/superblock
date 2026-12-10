import { Dialog } from "@astryxdesign/core/Dialog";
import { XIcon } from "../lib/icons";
import { modKey } from "../lib/ui";
import { Keyboard } from "@lucasmarkes/hairline/react";
import { Art } from "./Art";

type Row = { keys: string[][]; what: string };

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Anywhere",
    rows: [
      { keys: [[modKey, "K"]], what: "Search commands and folders" },
      { keys: [[modKey, "B"]], what: "Hide or show the sidebar" },
      { keys: [["?"]], what: "Show this list" },
    ],
  },
  {
    title: "After a scan",
    rows: [
      { keys: [["1"], ["5"]], what: "Go to a tab: Overview, Folders, File types, Age, Growth" },
      { keys: [["R"]], what: "Scan again" },
      { keys: [["/"]], what: "Search folder names" },
    ],
  },
  {
    title: "In the folder list",
    rows: [
      { keys: [["Backspace"]], what: "Go up one folder" },
      { keys: [["↑"], ["↓"]], what: "Move through the tree" },
      { keys: [["→"], ["←"]], what: "Expand or collapse a folder" },
      { keys: [["Enter"]], what: "Expand folder or open file" },
    ],
  },
  { title: "While scanning", rows: [{ keys: [["Esc"]], what: "Cancel the scan" }] },
];

/** The keyboard shortcuts, behind the `?` key and the sidebar's keyboard button. */
export function KeyboardSheet({ onClose }: { onClose: () => void }) {
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={480} maxHeight="85dvh" purpose="form" aria-label="Keyboard shortcuts">
      <div className="settings">
        <div className="settings-head">
          <h2 className="dialog-title">Keyboard shortcuts</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <XIcon />
          </button>
        </div>
        <Art figure={Keyboard} width={150} play={false} label="A keyboard" plate="var(--raised)" />
        {GROUPS.map((g) => (
          <section className="settings-section" key={g.title}>
            <h3 className="sub-h">{g.title}</h3>
            <dl className="keys">
              {g.rows.map((r) => (
                <div key={r.what}>
                  <dt>
                    {r.keys.map((combo, i) => (
                      <span key={i}>
                        {i > 0 && <span className="faint"> to </span>}
                        {combo.map((k, j) => (
                          <span key={k}>
                            {j > 0 && " "}
                            <kbd>{k}</kbd>
                          </span>
                        ))}
                      </span>
                    ))}
                  </dt>
                  <dd>{r.what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
