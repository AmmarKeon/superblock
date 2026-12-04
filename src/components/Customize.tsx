import { Switch } from "@astryxdesign/core/Switch";
import { Stack } from "@lucasmarkes/hairline/react";
import { useUi, type WidgetDef } from "../lib/ui";
import { XIcon } from "../lib/icons";
import { Art } from "./Art";

/** The pencil panel: switch each chart, number and table of a tab on or off. Saved locally. */
export function Customize({ tab, title, defs, onClose }: { tab: string; title: string; defs: WidgetDef[]; onClose: () => void }) {
  const { isShown, toggleWidget } = useUi();
  const groups = [...new Set(defs.map((d) => d.group))];
  const shown = defs.filter((d) => isShown(tab, d.id)).length;
  return (
    <section className="panel customize" aria-label={`Customize ${title}`}>
      <div className="customize-head">
        <Art figure={Stack} width={56} play={false} label="Stacked layers" plate="var(--surface)" />
        <div style={{ flex: 1 }}>
          <h2>{title}</h2>
          <div className="faint num" style={{ fontSize: 12 }}>
            {shown} of {defs.length} shown · your changes switch the view to Custom
          </div>
        </div>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <XIcon />
        </button>
      </div>
      <div className="customize-groups">
        {groups.map((g) => (
          <div key={g}>
            <h3 className="sub-h">{g}</h3>
            <div className="customize-list">
              {defs
                .filter((d) => d.group === g)
                .map((d) => (
                  <Switch key={d.id} size="sm" label={d.label} value={isShown(tab, d.id)} onChange={() => toggleWidget(tab, d.id)} />
                ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
