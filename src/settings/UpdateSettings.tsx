import { Button } from "@astryxdesign/core/Button";
import { Switch } from "@astryxdesign/core/Switch";
import { usePref } from "../lib/prefs";
import { AUTO_KEY, checkForUpdates, useUpdate } from "../lib/updater";

/**
 * Automatic update checks and Check for updates. Owned by issue #11 (updater).
 * A newer version shows in the banner at the top of the main area; this section says
 * "up to date" or "couldn't reach GitHub" for a check made here.
 */
export function UpdateSettings() {
  const [auto, setAuto] = usePref(AUTO_KEY, true);
  const { state } = useUpdate();

  let result: string | null = null;
  let isError = false;
  if (state.kind === "checking") result = "Checking…";
  else if (state.kind === "current" && state.source === "settings") result = `You're up to date (${state.version})`;
  else if (state.kind === "unreachable" && state.source === "settings") {
    result = `Couldn't reach GitHub: ${state.reason}`;
    isError = true;
  } else if (state.kind === "available") result = `Superblock ${state.version} is available. See the banner at the top of the window.`;
  else if (state.kind === "downloading" || state.kind === "installing") result = `Updating to Superblock ${state.version}…`;
  else if (state.kind === "failed") {
    result = `Update failed: ${state.reason}`;
    isError = true;
  }

  return (
    <section className="settings-section">
      <h3 className="sub-h">Updates</h3>
      <Switch
        label="Check for updates automatically"
        description="Once a day at most, when Superblock starts. Updates install only when you say so."
        value={auto}
        onChange={setAuto}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <Button
          label="Check for updates"
          variant="secondary"
          size="sm"
          isLoading={state.kind === "checking"}
          isDisabled={state.kind === "downloading" || state.kind === "installing"}
          onClick={() => void checkForUpdates("settings")}
        />
        {result && (
          <span className={isError ? "error-line" : "muted"} role="status" style={{ overflowWrap: "anywhere", minWidth: 0 }}>
            {result}
          </span>
        )}
      </div>
    </section>
  );
}
