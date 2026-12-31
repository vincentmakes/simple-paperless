/**
 * Writes what the website (website/) and the documentation (docs/) take over from
 * the app, so that neither has a copy somebody has to keep in step by hand:
 *
 * - docs/logo-mark.svg, docs/favicon.svg and the font in docs/fonts/, which both share,
 *   with the licence texts of the font and of the icons
 * - website/css/tokens.css, the design tokens (src/theme/tokens.ts) as CSS variables
 * - the icons in the pages of website/, between the two marker comments: one
 *   <symbol> for every `#i-<name>` the page uses, where <name> is a Material Symbol
 * - website/favicon.ico and website/assets/brand/, the app's icons
 *
 * Run `npm run gen:website` after changing the logo, the tokens, or the icons a page
 * uses, and commit the result. After `npm run gen:app-icons`, not before.
 * Needs Node 22.18 or later (it imports TypeScript) and Playwright's Chromium.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { LOGO } from "../src/components/logo.ts";
import { logo } from "../src/theme/tokens.ts";
import { favicon, lockupOnBrand, mark, svg } from "./logo-svg.mjs";
import { websiteTokens } from "./website-tokens.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const docs = path.join(root, "docs");
const website = path.join(root, "website");
const modules = path.join(root, "frontend/node_modules");

// ── For both sites ───────────────────────────────────────────────────────

// The mark alone, for a bar in the brand's own colour.
fs.writeFileSync(path.join(docs, "logo-mark.svg"), svg(mark({ sheet: logo.sheet.onBrand })));
fs.writeFileSync(path.join(docs, "favicon.svg"), favicon);

const inter = path.join(modules, "@fontsource-variable/inter");
fs.mkdirSync(path.join(docs, "fonts"), { recursive: true });
fs.copyFileSync(
  path.join(inter, "files/inter-latin-wght-normal.woff2"),
  path.join(docs, "fonts/inter-latin-wght-normal.woff2"),
);
fs.copyFileSync(path.join(inter, "LICENSE"), path.join(docs, "fonts/LICENSE-Inter.txt"));
// The pages carry these icons, and Apache 2.0 wants its text to go along with them.
fs.copyFileSync(
  path.join(modules, "@material-symbols/svg-400/LICENSE"),
  path.join(docs, "fonts/LICENSE-Material-Symbols.txt"),
);

// ── Tokens and icons of the website ──────────────────────────────────────

fs.writeFileSync(path.join(website, "css/tokens.css"), websiteTokens());

/** What is not a Material Symbol. GitHub and LinkedIn: their own marks. */
const SPECIAL = {
  logo: lockupOnBrand
    .replace(/^<svg [^>]*viewBox="([^"]+)">/, '<symbol id="i-logo" viewBox="$1">')
    .replace("</svg>", "</symbol>")
    .replace(/\n\s*/g, ""),
  leaf: `<symbol id="i-leaf" viewBox="15 20 31 27"><path fill="currentColor" d="${LOGO.leaf}"/></symbol>`,
  github:
    '<symbol id="i-github" viewBox="0 0 24 24"><path fill="currentColor" d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/></symbol>',
  linkedin:
    '<symbol id="i-linkedin" viewBox="0 0 24 24"><path fill="currentColor" d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></symbol>',
};

function symbol(name) {
  if (SPECIAL[name]) return SPECIAL[name];
  const file = path.join(modules, `@material-symbols/svg-400/outlined/${name}.svg`);
  const d = fs.readFileSync(file, "utf-8").match(/<path d="([^"]+)"/)[1];
  return `<symbol id="i-${name}" viewBox="0 -960 960 960"><path fill="currentColor" d="${d}"/></symbol>`;
}

const MARKERS = /(<!-- icons: npm run gen:website -->\n)[\s\S]*?( *<!-- \/icons -->)/;
for (const file of ["index.html", "404.html"]) {
  const page = path.join(website, file);
  const html = fs.readFileSync(page, "utf-8");
  if (!MARKERS.test(html)) throw new Error(`${file} has no marker comments for the icons`);
  const names = new Set([...html.matchAll(/<use href="#i-([\w-]+)"/g)].map((match) => match[1]));
  const symbols = [...names].sort().map((name) => `    ${symbol(name)}\n`);
  fs.writeFileSync(
    page,
    html.replace(MARKERS, (_, start, end) => `${start}${symbols.join("")}${end}`),
  );
}

// ── Icons of the site itself ─────────────────────────────────────────────

const icons = path.join(root, "frontend/public");
fs.mkdirSync(path.join(website, "assets/brand"), { recursive: true });
for (const file of ["icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "apple-touch-icon.png"]) {
  fs.copyFileSync(path.join(icons, file), path.join(website, "assets/brand", path.basename(file)));
}

/** An .ico is a table of contents with whole PNG files behind it. */
function ico(pictures) {
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let offset = head.length;
  pictures.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    head.writeUInt8(size, entry);
    head.writeUInt8(size, entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pictures.map(({ png }) => png)]);
}

const browser = await chromium.launch();
const page = await browser.newPage();
const pictures = [];
for (const size of [16, 32, 48]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${favicon}`,
  );
  pictures.push({ size, png: await page.screenshot({ omitBackground: true }) });
}
await browser.close();
fs.writeFileSync(path.join(website, "favicon.ico"), ico(pictures));
