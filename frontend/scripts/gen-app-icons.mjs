/**
 * Draws the browser tab icon and the icons of the installed app from the logo
 * (src/components/logo.ts) in the brand colours (src/theme/tokens.ts).
 *
 * Run `npm run gen:app-icons` after changing either, and commit the result.
 * Needs Node 22.18 or later (it imports TypeScript) and Playwright's Chromium.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { LOGO } from "../src/components/logo.ts";
import { brand, ink } from "../src/theme/tokens.ts";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");

const mark = (sheet, detail) => `  <path fill="${sheet}" d="${LOGO.sheet}"/>
  <path fill="${brand.primaryLight}" d="${LOGO.fold}"/>
  <path fill="${detail}" d="${LOGO.leaf}"/>
  <path fill="none" stroke="${sheet}" stroke-width="${LOGO.stemWidth}" stroke-linecap="round" d="${LOGO.stem}"/>
`;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO.viewBox}">\n${body}</svg>\n`;

/** The mark on nothing, for tabs and desktops. */
const plain = svg(mark(brand.primary, ink.light));
/**
 * The mark on a full square, for systems that cut icons to a shape of their
 * own. They may cut away all but a circle of 80 % of the width.
 */
const tile = (scale) => {
  const shift = 16 * (1 - scale);
  return svg(
    `  <path fill="${brand.primary}" d="M0 0h32v32H0Z"/>
  <g transform="translate(${shift + 0.5 * scale} ${shift}) scale(${scale})">
${mark(ink.light, brand.primary)}  </g>
`,
  );
};

fs.mkdirSync(path.join(out, "icons"), { recursive: true });
fs.writeFileSync(path.join(out, "favicon.svg"), plain);

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, source] of [
  ["icons/icon-192.png", 192, plain],
  ["icons/icon-512.png", 512, plain],
  ["icons/maskable-512.png", 512, tile(0.62)],
  ["apple-touch-icon.png", 180, tile(0.7)],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${source}`,
  );
  await page.screenshot({ path: path.join(out, file), omitBackground: true });
}
await browser.close();
