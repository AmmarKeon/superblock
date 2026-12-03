import { CATS } from "../lib/palette";
import { useUi } from "../lib/ui";

/**
 * Category legend where each item switches its category on or off in every chart.
 * `present` limits it to categories that have data.
 */
export function CatLegend({ present, extra }: { present?: (i: number) => boolean; extra?: React.ReactNode }) {
  const { hiddenCats, toggleCat, showAllCats } = useUi();
  return (
    <div className="legend" role="group" aria-label="Show or hide file types">
      {CATS.map((c, i) =>
        present && !present(i) ? null : (
          <button
            key={c.name}
            className="legend-btn"
            aria-pressed={!hiddenCats.includes(i)}
            onClick={() => toggleCat(i)}
            title={hiddenCats.includes(i) ? `Show ${c.name}` : `Hide ${c.name}`}
          >
            <i className="swatch" style={{ background: hiddenCats.includes(i) ? "transparent" : c.color, boxShadow: `inset 0 0 0 1.5px ${c.color}` }} />
            {c.name}
          </button>
        ),
      )}
      {extra}
      {hiddenCats.length > 0 && (
        <button className="link-btn" onClick={showAllCats}>
          Show all
        </button>
      )}
    </div>
  );
}
