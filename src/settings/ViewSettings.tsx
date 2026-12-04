import { ViewSwitch, VIEW_LEVELS } from "../components/ViewSwitch";
import { useUi } from "../lib/ui";

/**
 * How much each tab shows (Simple / Full / Custom). Owned by the navigation work.
 * Renders its own <section className="settings-section"> with an <h3>.
 */
export function ViewSettings() {
  const { level } = useUi();
  return (
    <section className="settings-section">
      <h3 className="sub-h">How much to show</h3>
      <ViewSwitch size="md" />
      <ul className="level-notes">
        {VIEW_LEVELS.map((l) => (
          <li key={l.value} className={l.value === level ? "on" : undefined}>
            <b>{l.label}</b> {l.about}
          </li>
        ))}
      </ul>
      <p className="panel-sub">Use the pencil above the results to choose what each tab shows. That switches to Custom, and your choices are remembered.</p>
    </section>
  );
}
