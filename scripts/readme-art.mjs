// Builds the README's download buttons from the app logo.  node scripts/readme-art.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const logo = readFileSync(new URL("src/assets/logo.svg", root), "utf8");
// Buttons are small, so they use the bold small-size mark.
const inner = readFileSync(new URL("src/assets/logo-small.svg", root), "utf8").replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const out = new URL("docs/media/", root);
mkdirSync(out, { recursive: true });
writeFileSync(new URL("logo.svg", out), logo);

const FONT = "Segoe UI, -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif";
const buttons = [
  ["windows", "Windows", ".exe or .msi installer"],
  ["macos", "macOS", ".dmg, Apple Silicon and Intel"],
  ["linux", "Linux", ".AppImage, .deb or .rpm"],
];

for (const [file, os, sub] of buttons) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="112" viewBox="0 0 460 112">
  <rect x="1.5" y="1.5" width="457" height="109" rx="22" fill="#1a1a19" stroke="#3a3a37" stroke-width="3"/>
  <g transform="translate(20 18) scale(0.594)">${inner}</g>
  <text x="112" y="46" font-family="${FONT}" font-size="20" fill="#a1a1aa">Download for</text>
  <text x="112" y="80" font-family="${FONT}" font-size="32" font-weight="600" fill="#f0efec">${os}</text>
  <text x="436" y="80" text-anchor="end" font-family="${FONT}" font-size="17" fill="#8f8e86">${sub}</text>
</svg>
`;
  writeFileSync(new URL(`download-${file}.svg`, out), svg);
}
console.log("ok");
