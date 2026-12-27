/**
 * Draws docs/social-preview.png, the picture GitHub and others show with a link
 * to the project: the logo, the name and the running app, in the theme's colours.
 *
 * It photographs the demo, so start that first (`npm run build`, `make demo`), then
 * run `npm run gen:social-preview` and commit the result. `APP_URL` is where the
 * demo runs, by default http://localhost:8989.
 * Needs Node 22.18 or later (it imports TypeScript) and Playwright's Chromium.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { brand, ink, radius, typography } from "../src/theme/tokens.ts";
import { invertedLogo } from "./logo-svg.mjs";

const APP_URL = process.env.APP_URL ?? "http://localhost:8989";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const browser = await chromium.launch();

/** The document list, as someone signed in to the demo sees it. */
async function photograph({ prepare, ...options }) {
  const context = await browser.newContext({ deviceScaleFactor: 2, locale: "en-US", ...options });
  const page = await context.newPage();
  await page.goto(APP_URL);
  await page.getByLabel("Username").fill("demo");
  await page.getByLabel("Password", { exact: true }).fill("demo");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText(/^[1-9][\d,]* documents$/).waitFor();
  await prepare?.(page);
  await page.mouse.move(0, 0);
  // Thumbnails, and whatever still fades.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  const picture = await page.screenshot();
  await context.close();
  return `data:image/png;base64,${picture.toString("base64")}`;
}

const desktop = await photograph({
  viewport: { width: 1180, height: 820 },
  prepare: async (page) => {
    await page.getByRole("button", { name: "Hide filters" }).click();
    await page.getByRole("button", { name: "Group by" }).click();
    await page.getByRole("menuitemradio", { name: "Tags" }).click();
    await page.getByRole("button", { name: "Collapse No tags" }).click();
    await page.locator(".ag-body-viewport").evaluate((list) => list.scrollTo(0, 0));
  },
});
const phone = await photograph({
  viewport: { width: 390, height: 780 },
  isMobile: true,
  hasTouch: true,
  colorScheme: "dark",
});

const font = fs.readFileSync(
  path.join(root, "frontend/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"),
);
/** A token with some transparency: `share` in percent. */
const thin = (color, share) => `color-mix(in srgb, ${color} ${share}%, transparent)`;

const html = `<!doctype html>
<style>
  @font-face {
    font-family: "Inter Variable";
    font-weight: 100 900;
    src: url("data:font/woff2;base64,${font.toString("base64")}") format("woff2");
  }
  * { box-sizing: border-box; margin: 0; }
  body {
    position: relative;
    width: 1280px;
    height: 640px;
    overflow: hidden;
    color: ${ink.light};
    background:
      radial-gradient(900px 700px at 78% 30%, ${thin(brand.primaryLight, 45)}, transparent),
      ${brand.primary};
    font-family: ${typography.fontFamily};
  }
  .text { position: absolute; left: 72px; top: 50%; width: 440px; transform: translateY(-50%); }
  .text svg { display: block; width: 104px; margin: 0 0 28px -13px; }
  h1 { font-size: 88px; font-weight: 700; line-height: 1; letter-spacing: -0.04em; }
  p { margin-top: 28px; font-size: 30px; font-weight: 500; line-height: 1.35; }
  img { position: absolute; display: block; }
  .desktop {
    left: 560px;
    top: 84px;
    width: 900px;
    border-radius: ${radius.surface}px;
    box-shadow: 0 0 0 1px ${thin(ink.dark, 12)}, 0 24px 64px ${thin(ink.dark, 35)};
  }
  .phone {
    right: 64px;
    top: 212px;
    width: 236px;
    border: 7px solid ${ink.dark};
    border-radius: 32px;
    box-shadow: 0 20px 56px ${thin(ink.dark, 50)};
  }
</style>
<div class="text">
  ${invertedLogo}
  <h1>Simple<br>Paperless</h1>
  <p>A mobile-friendly client for Paperless-ngx</p>
</div>
<img class="desktop" src="${desktop}" alt="">
<img class="phone" src="${phone}" alt="">`;

const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
await page.setContent(html);
await page.evaluate("document.fonts.ready.then(() => true)");
await page.screenshot({ path: path.join(root, "docs/social-preview.png") });
await browser.close();
