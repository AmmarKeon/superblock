import { Dialog } from "@astryxdesign/core/Dialog";
import { XIcon } from "../lib/icons";
import { ViewSettings } from "./ViewSettings";
import { ThemeSettings } from "./ThemeSettings";
import { UpdateSettings } from "./UpdateSettings";
import { SourceSettings } from "./SourceSettings";
import { DuplicateSettings } from "./DuplicateSettings";
import { version } from "../../package.json";

/**
 * The Settings window. Each feature owns one section file in src/settings/, so
 * features can be built side by side without editing the same lines. Everything
 * here is saved with the other preferences (lib/prefs.ts) on this computer only.
 */
export function Settings({ onClose }: { onClose: () => void }) {
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={560} maxHeight="85dvh" purpose="form" aria-label="Settings">
      <div className="settings">
        <div className="settings-head">
          <h2 className="dialog-title">Settings</h2>
          <button className="icon-btn" aria-label="Close settings" onClick={onClose}>
            <XIcon />
          </button>
        </div>
        <ViewSettings />
        <ThemeSettings />
        <UpdateSettings />
        <SourceSettings />
        <DuplicateSettings />
        <section className="settings-section">
          <h3 className="sub-h">About</h3>
          <div className="muted num">Superblock {version}</div>
        </section>
      </div>
    </Dialog>
  );
}
