// Chart colours are CSS custom properties (src/styles.css), so a theme switch
// repaints every chart without re-rendering. The values live there, one set per
// theme; this file maps each category and age bucket to its slot.
//
// Categories: the validated categorical palette (dataviz skill, palette.md),
// dark and light steps of the same hues. The order is the colour-blind-safety
// mechanism: categories keep these slots forever.
export const CATS = [
  { name: "Video", color: "var(--cat-1)" },
  { name: "Apps & games", color: "var(--cat-2)" },
  { name: "Images & 3D", color: "var(--cat-3)" },
  { name: "Archives & disks", color: "var(--cat-4)" },
  { name: "Audio", color: "var(--cat-5)" },
  { name: "Documents", color: "var(--cat-6)" },
  { name: "Code & data", color: "var(--cat-7)" },
  { name: "Cache, temp & logs", color: "var(--cat-8)" },
  { name: "Other", color: "var(--cat-9)" },
] as const;

// Age is ordinal, so it gets a one-hue ramp, and the oldest data always stands
// out most: lightest on dark, darkest on light. Cold data is what you came to
// find. Both ramps are evenly spaced in OKLab lightness between steps of the
// blue ramp, so neighbouring buckets stay distinguishable
// (validate_palette --ordinal passes for both).
export const AGES = [
  { name: "This week", short: "<1w", color: "var(--age-1)" },
  { name: "This month", short: "<1m", color: "var(--age-2)" },
  { name: "Last 6 months", short: "<6m", color: "var(--age-3)" },
  { name: "Last year", short: "<1y", color: "var(--age-4)" },
  { name: "1–3 years", short: "1–3y", color: "var(--age-5)" },
  { name: "Over 3 years", short: "3y+", color: "var(--age-6)" },
] as const;

// Diverging pair for growth: grew is warm, shrank is cool.
export const GREW = "var(--grew)";
export const SHRANK = "var(--shrank)";
export const SEQ = "var(--seq)";

// Neutrals for marks that carry no category.
export const NEUTRAL = {
  /** Space the scan can't see (Overview disk bar). */
  hidden: "var(--space-hidden)",
  /** Free space (Overview disk bar). */
  free: "var(--space-free)",
  /** Files directly in a folder, not in its subfolders (row bar). */
  filesHere: "var(--files-here)",
  /** A scatter dot whose category isn't coloured. */
  other: "var(--dot-other)",
  /** The centre line of a diverging bar. */
  centre: "var(--centre-line)",
  /** The Concentration chart's guide line. */
  guide: "var(--guide-line)",
  /** Reference lines inside a chart (the scatter's average-size diagonals). */
  axis: "var(--axis-line)",
  /** Heatmap: an empty cell, a full cell, and the text on a full cell. */
  heatEmpty: "var(--heat-empty)",
  heatFull: "var(--heat-full)",
  heatInkFull: "var(--heat-ink-full)",
} as const;
