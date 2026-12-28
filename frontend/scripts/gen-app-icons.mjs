/**
 * Draws the browser tab icon, the icons of the installed app and the header of
 * the README from the logo (src/components/logo.ts) in the brand colours
 * (src/theme/tokens.ts).
 *
 * Run `npm run gen:app-icons` after changing either, and commit the result.
 * Needs Node 22.18 or later (it imports TypeScript) and Playwright's Chromium.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { brand, logo } from "../src/theme/tokens.ts";
import { favicon, lockupOnDark, lockupOnLight, mark, plainLogo, svg } from "./logo-svg.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.join(root, "frontend/public");

/**
 * The mark on a full square, for systems that cut icons to a shape of their
 * own. They may cut away all but a circle of 80 % of the width.
 */
const tile = (scale) => {
  const shift = 24 * (1 - scale);
  return svg(
    `  <path fill="${brand.primary}" d="M0 0h48v48H0Z"/>
  <g transform="translate(${shift} ${shift}) scale(${scale})">
${mark({ sheet: logo.sheet.onBrand })}  </g>
`,
  );
};

fs.mkdirSync(path.join(out, "icons"), { recursive: true });
fs.writeFileSync(path.join(out, "favicon.svg"), favicon);
fs.writeFileSync(path.join(root, "docs/logo.svg"), lockupOnLight);
fs.writeFileSync(path.join(root, "docs/logo-dark.svg"), lockupOnDark);

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, source] of [
  ["icons/icon-192.png", 192, plainLogo],
  ["icons/icon-512.png", 512, plainLogo],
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
