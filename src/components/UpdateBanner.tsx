import { useEffect, useState, type ReactNode } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog } from "@astryxdesign/core/Dialog";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { api } from "../lib/api";
import { bytes } from "../lib/format";
import { XIcon } from "../lib/icons";
import {
  checkAtStartup,
  dismissResult,
  hideUntilNextLaunch,
  installUpdate,
  openReleasePage,
  useUpdate,
} from "../lib/updater";

/**
 * The "a new version is ready" banner at the top of the main area. Owned by issue #11
 * (updater). Renders null until there is something to say. Results of a check made from
 * Settings show in Settings, not here.
 */
export function UpdateBanner({ scanning = false }: { scanning?: boolean }) {
  const { state, hidden } = useUpdate();
  const [notesOpen, setNotesOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  useEffect(checkAtStartup, []);

  const restart = () => (scanning ? setConfirmCancel(true) : void installUpdate());
  const later = <Button key="later" label="Later" variant="ghost" size="sm" onClick={hideUntilNextLaunch} />;

  let banner: ReactNode = null;
  switch (state.kind) {
    case "checking":
      if (state.source === "palette") banner = <Banner status="info" title="Checking for updates…" />;
      break;
    case "current":
      if (state.source === "palette")
        banner = <Banner status="success" title={`You're up to date (${state.version})`} isDismissable onDismiss={dismissResult} />;
      break;
    case "unreachable":
      if (state.source === "palette")
        banner = <Banner status="error" title="Couldn't reach GitHub" description={state.reason} isDismissable onDismiss={dismissResult} />;
      break;
    case "available": {
      const notes = state.notes && <Button key="notes" label="What's new" variant="ghost" size="sm" onClick={() => setNotesOpen(true)} />;
      banner = state.selfUpdate ? (
        <Banner
          status="info"
          title={`Superblock ${state.version} is ready to install`}
          endContent={[notes, later, <Button key="go" label="Restart and update" variant="primary" size="sm" onClick={restart} />]}
        />
      ) : (
        <Banner
          status="info"
          title={`Superblock ${state.version} is available`}
          description="This copy was installed by your package manager, so download the new version from the release page."
          endContent={[notes, later, <Button key="go" label="Download" variant="primary" size="sm" onClick={() => void openReleasePage()} />]}
        />
      );
      break;
    }
    case "downloading":
      banner = (
        <Banner
          status="info"
          title={`Downloading Superblock ${state.version}`}
          description={
            <div style={{ display: "grid", gap: 6, marginTop: 6, minWidth: 240 }}>
              <ProgressBar
                label={`Downloading Superblock ${state.version}`}
                isLabelHidden
                value={state.total ? state.done : 0}
                max={state.total ?? 1}
                isIndeterminate={!state.total}
              />
              <span className="muted num">
                {bytes(state.done)}
                {state.total ? ` of ${bytes(state.total)}` : ""}
              </span>
            </div>
          }
        />
      );
      break;
    case "installing":
      banner = <Banner status="info" title={`Installing Superblock ${state.version}`} description="Superblock restarts on the new version in a moment." />;
      break;
    case "failed":
      banner = (
        <Banner
          status="error"
          title={`Update failed: ${state.reason}`}
          description="Nothing was installed. This version keeps running."
          endContent={[later, <Button key="retry" label="Try again" variant="secondary" size="sm" onClick={restart} />]}
        />
      );
      break;
  }

  const showsUpdate = state.kind === "available" || state.kind === "failed";
  if (hidden && showsUpdate) banner = null;

  return (
    <>
      {banner && <div style={{ padding: "12px 28px 0" }}>{banner}</div>}
      {notesOpen && showsUpdate && (
        <Dialog isOpen onOpenChange={(o) => !o && setNotesOpen(false)} width={560} aria-label={`What's new in Superblock ${state.version}`}>
          <div className="settings">
            <div className="settings-head">
              <h2 className="dialog-title">What's new in Superblock {state.version}</h2>
              <button className="icon-btn" aria-label="Close" onClick={() => setNotesOpen(false)}>
                <XIcon />
              </button>
            </div>
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "60vh", overflowY: "auto", lineHeight: 1.5 }}>{state.notes}</div>
          </div>
        </Dialog>
      )}
      {confirmCancel && (
        <Dialog isOpen onOpenChange={(o) => !o && setConfirmCancel(false)} width={460} purpose="required" aria-label="Cancel the scan and update?">
          <div className="scan-dialog">
            <h2 className="dialog-title">Cancel the scan and update?</h2>
            <p className="panel-sub">A scan is running. Superblock cancels it, installs the update and restarts. Scan again after the restart.</p>
            <div className="dialog-actions">
              <Button label="Keep scanning" variant="secondary" onClick={() => setConfirmCancel(false)} />
              <Button
                label="Cancel scan and update"
                variant="primary"
                onClick={() => {
                  setConfirmCancel(false);
                  void api.cancel().finally(installUpdate);
                }}
              />
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
