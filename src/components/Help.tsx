import type { ReactNode } from "react";
import { Popover } from "@astryxdesign/core/Popover";
import { useSimple } from "../lib/ui";

/**
 * A small `?` that opens a short explanation. Keyboard: Tab to it, Enter or Space
 * opens, Escape closes and returns focus. The explanation is plain text, never needed
 * to use the panel.
 */
export function HelpTip({ about, children }: { about: string; children: ReactNode }) {
  return (
    <Popover label={about} width={300} placement="below" alignment="start" hasAutoFocus={false} isModal={false} content={<div className="help-text">{children}</div>}>
      <button type="button" className="help-btn" aria-label={`What is ${about}?`} title={`What is ${about}?`}>
        ?
      </button>
    </Popover>
  );
}

/**
 * A panel heading with its explanation: written out under the heading in Simple,
 * behind a `?` next to it in Full and Custom.
 */
export function PanelHead({ title, help, children }: { title: string; help: ReactNode; children?: ReactNode }) {
  const simple = useSimple();
  return (
    <div className="panel-head">
      <div>
        <h2 className="panel-title">
          {title}
          {!simple && <HelpTip about={title}>{help}</HelpTip>}
        </h2>
        {simple && <p className="panel-sub">{help}</p>}
      </div>
      {children}
    </div>
  );
}

/** An explanation for a panel without a heading (a row of numbers): inline in Simple, a `?` in the corner otherwise. */
export function PanelNote({ about, children }: { about: string; children: ReactNode }) {
  const simple = useSimple();
  if (simple) return <p className="panel-sub" style={{ marginTop: 16 }}>{children}</p>;
  return (
    <div className="panel-corner">
      <HelpTip about={about}>{children}</HelpTip>
    </div>
  );
}
