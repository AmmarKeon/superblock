import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { DEFAULT_DUPE_MIN, DUPE_MIN_KEY, DUPE_MIN_SIZES } from "../lib/api";
import { bytes } from "../lib/format";
import { usePref } from "../lib/prefs";

/**
 * Duplicate search options: the smallest file a scan remembers by name, so the Duplicates tab can
 * compare it. Smaller files cost memory (one entry each), so the default is 1 MB.
 */
export function DuplicateSettings() {
  const [min, setMin] = usePref<number>(DUPE_MIN_KEY, DEFAULT_DUPE_MIN);
  return (
    <section className="settings-section">
      <h3 className="sub-h">Duplicates</h3>
      <div>
        <span className="control-label">Compare files of at least</span>
        <SegmentedControl label="Smallest file to compare" size="sm" value={String(min)} onChange={(v) => setMin(Number(v))}>
          {DUPE_MIN_SIZES.map((n) => (
            <SegmentedControlItem key={n} value={String(n)} label={bytes(n)} />
          ))}
        </SegmentedControl>
      </div>
      <p className="panel-sub">
        Takes effect on the next scan. Superblock only reads file contents when you press Find duplicates on the Duplicates tab, and only to compare files that might be identical.
      </p>
    </section>
  );
}
