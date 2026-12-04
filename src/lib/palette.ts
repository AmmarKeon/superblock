// Dark-mode steps of the validated categorical palette (dataviz skill, palette.md).
// The order is the colour-blind-safety mechanism: categories keep these slots forever.
export const CATS = [
  { name: "Video", color: "#3987e5" },
  { name: "Apps & games", color: "#d95926" },
  { name: "Images & 3D", color: "#199e70" },
  { name: "Archives & disks", color: "#c98500" },
  { name: "Audio", color: "#d55181" },
  { name: "Documents", color: "#0ca30c" },
  { name: "Code & data", color: "#9085e9" },
  { name: "Cache, temp & logs", color: "#e66767" },
  { name: "Other", color: "#6f6e69" },
] as const;

// Age is ordinal, so it gets a one-hue ramp. On a dark surface "more" is lighter,
// so the oldest data is the brightest: cold data is what you came to find.
// Steps are evenly spaced in OKLab lightness between ramp steps 600 and 150, so
// neighbouring buckets stay distinguishable (validate_palette --ordinal passes).
export const AGES = [
  { name: "This week", short: "<1w", color: "#184f95" },
  { name: "This month", short: "<1m", color: "#2367bb" },
  { name: "Last 6 months", short: "<6m", color: "#3381df" },
  { name: "Last year", short: "<1y", color: "#5e9ee9" },
  { name: "1–3 years", short: "1–3y", color: "#8ab9f0" },
  { name: "Over 3 years", short: "3y+", color: "#b7d3f6" },
] as const;

// Diverging pair for growth: grew is warm, shrank is cool.
export const GREW = "#e66767";
export const SHRANK = "#3987e5";
export const SEQ = "#3987e5";
