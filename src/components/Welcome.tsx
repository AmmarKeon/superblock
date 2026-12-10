import { useState } from "react";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Button } from "@astryxdesign/core/Button";
import { readPref, writePref } from "../lib/prefs";
import { useUi } from "../lib/ui";
import { Exploded } from "@lucasmarkes/hairline/react";
import { Art } from "./Art";

const KEY = "welcomed";

/**
 * Asked once, the first time the app opens: how much to show. Anyone who already has
 * a saved view (an earlier version, or an answer here) is never asked.
 */
export function Welcome() {
  const { setLevel } = useUi();
  const [open, setOpen] = useState(
    () => !readPref<boolean>(KEY, false) && readPref("view-level", null) == null && readPref("detail-level", null) == null && readPref("hidden-widgets", null) == null,
  );
  if (!open) return null;
  const answer = (level: "simple" | "full") => {
    setLevel(level);
    writePref(KEY, true);
    setOpen(false);
  };
  return (
    <Dialog isOpen onOpenChange={(o) => !o && answer("full")} width={480} purpose="form" aria-label="How much do you want to see?">
      <div className="scan-dialog">
        <Art figure={Exploded} width={150} label="An app window in layers" plate="var(--raised)" />
        <h2 className="dialog-title">How much do you want to see?</h2>
        <p className="panel-sub">
          Superblock shows where your disk space went. Keep it simple for the main charts with a plain explanation under each, or see every chart and number. You can switch any time, in the bar above the results or in Settings.
        </p>
        <div className="dialog-actions">
          <Button label="Show me everything" variant="secondary" onClick={() => answer("full")} />
          <Button label="Keep it simple" variant="primary" onClick={() => answer("simple")} />
        </div>
      </div>
    </Dialog>
  );
}
