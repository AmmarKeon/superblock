import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { THEME_CHOICES, setTheme, useTheme, type ThemeChoice } from "../lib/theme";

/**
 * Light, dark or follow the system. Owned by issue #5 (light theme).
 * Renders its own <section className="settings-section"> with an <h3>, or null when it has nothing to show.
 */
export function ThemeSettings() {
  const theme = useTheme();
  return (
    <section className="settings-section">
      <h3 className="sub-h">Theme</h3>
      <div>
        <SegmentedControl label="Theme" value={theme} onChange={(v) => setTheme(v as ThemeChoice)}>
          {THEME_CHOICES.map((c) => (
            <SegmentedControlItem key={c.value} value={c.value} label={c.label} />
          ))}
        </SegmentedControl>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        System follows your computer's light or dark setting, and changes with it.
      </p>
    </section>
  );
}
