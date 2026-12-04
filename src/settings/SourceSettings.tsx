import { Switch } from "@astryxdesign/core/Switch";
import { setSourcesOn, useSourcesOn } from "../lib/sources";

/** "Find where downloads came from": reads file metadata, never contents. Off by default. */
export function SourceSettings() {
  const on = useSourcesOn();
  return (
    <section className="settings-section">
      <h3 className="sub-h">Download sources</h3>
      <Switch label="Find where downloads came from" value={on} onChange={(v) => setSourcesOn(Boolean(v))} />
      <p className="panel-sub">
        Reads the note your system keeps on each downloaded file about the site it came from (not the file itself). It stays on this computer, in memory, and turning it off forgets it.
      </p>
    </section>
  );
}
