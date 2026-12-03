import type { ComponentType } from "react";

type Figure = ComponentType<{ play?: boolean; intensity?: number; theme?: "auto" | "light" | "dark"; label?: string }>;

/**
 * A Hairline line figure, sized by width (they draw at 5:4).
 * They are plain SVG lines and rest under prefers-reduced-motion, so they are cheap to use often.
 */
export function Art({ figure: F, width = 160, play = true, label, plate }: { figure: Figure; width?: number; play?: boolean; label: string; plate?: string }) {
  return (
    <div className="art" style={{ width, ...(plate ? ({ "--hairline-plate": plate } as React.CSSProperties) : {}) }}>
      <F play={play} intensity={0.55} theme="dark" label={label} />
    </div>
  );
}
