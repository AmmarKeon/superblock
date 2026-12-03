// Builds the app icons from two SVGs: a bold, simplified mark for small sizes
// (taskbar, title bar, file lists) and the detailed one for large sizes.
// Rasterizes with headless Edge/Chrome, then packs a multi-size icon.ico.
//   node scripts/icons.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("../", import.meta.url);
const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const small = readFileSync(new URL("src/assets/logo-small.svg", root), "utf8");
const large = readFileSync(new URL("src/assets/logo.svg", root), "utf8");
const work = mkdtempSync(join(tmpdir(), "sb-icons-"));

function render(svg, size) {
  const html = join(work, `${size}.html`);
  const png = join(work, `${size}.png`);
  const body = svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
  writeFileSync(html, `<!doctype html><html><body style="margin:0;background:transparent">${body}</body></html>`);
  execFileSync(BROWSER, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${join(work, "profile")}`,
    "--default-background-color=00000000", "--force-device-scale-factor=1",
    `--window-size=${size},${size}`, `--screenshot=${png}`, `file:///${html.replace(/\\/g, "/")}`,
  ], { stdio: "ignore" });
  return readFileSync(png);
}

// Small sizes use the simplified mark; 64 px and up use the detailed one.
const pick = (size) => (size <= 48 ? small : large);
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const pngs = new Map(sizes.map((s) => [s, render(pick(s), s)]));

// ICO with embedded PNGs (valid since Windows Vista).
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const data = pngs.get(s);
  const e = 6 + i * 16;
  header.writeUInt8(s >= 256 ? 0 : s, e);
  header.writeUInt8(s >= 256 ? 0 : s, e + 1);
  header.writeUInt16LE(1, e + 4);
  header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(data.length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += data.length;
});
writeFileSync(new URL("src-tauri/icons/icon.ico", root), Buffer.concat([header, ...sizes.map((s) => pngs.get(s))]));

// Loose PNGs Tauri bundles for Linux and the Windows Store tiles.
const write = (name, size) => writeFileSync(new URL(`src-tauri/icons/${name}`, root), render(pick(size), size));
write("32x32.png", 32);
write("64x64.png", 64);
write("128x128.png", 128);
write("128x128@2x.png", 256);
write("icon.png", 512);
write("Square30x30Logo.png", 30);
write("Square44x44Logo.png", 44);
write("Square71x71Logo.png", 71);
write("Square89x89Logo.png", 89);
write("Square107x107Logo.png", 107);
write("Square142x142Logo.png", 142);
write("Square150x150Logo.png", 150);
write("Square284x284Logo.png", 284);
write("Square310x310Logo.png", 310);
write("StoreLogo.png", 50);

rmSync(work, { recursive: true, force: true });
console.log("icons written");
