import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { useUi, type ViewLevel } from "../lib/ui";

/** What each view level means, in one line. Shared by the switch and Settings. */
export const VIEW_LEVELS: { value: ViewLevel; label: string; about: string }[] = [
  { value: "simple", label: "Simple", about: "The main charts and numbers, with a plain explanation under each." },
  { value: "full", label: "Full", about: "Every chart, number and control." },
  { value: "custom", label: "Custom", about: "Only what you pick with the pencil." },
];

/**
 * The one switch for how much each tab shows. Picking Custom for the first time
 * starts from what is on screen; `onCustom` lets the caller open the pencil panel.
 */
export function ViewSwitch({ size = "sm", onCustom }: { size?: "sm" | "md"; onCustom?: () => void }) {
  const { level, setLevel, hasCustom } = useUi();
  const about = VIEW_LEVELS.find((l) => l.value === level)?.about;
  return (
    <div className="view-switch" title={about}>
      <SegmentedControl
        label="How much to show"
        size={size}
        value={level}
        onChange={(v) => {
          const next = v as ViewLevel;
          setLevel(next);
          if (next === "custom" && !hasCustom) onCustom?.();
        }}
      >
        {VIEW_LEVELS.map((l) => (
          <SegmentedControlItem key={l.value} value={l.value} label={l.label} />
        ))}
      </SegmentedControl>
    </div>
  );
}
