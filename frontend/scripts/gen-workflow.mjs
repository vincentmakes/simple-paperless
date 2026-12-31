/**
 * Draws docs/workflow.png and docs/workflow-dark.png, the picture in the README of a
 * paper's way from the scanner to the archive: what Paperless-ngx, an AI tool and this
 * app each do to it, and the tags that hand it from one to the next. In the theme's
 * colours (src/theme/tokens.ts), the app's font and the app's icons.
 *
 * Run `npm run gen:workflow` after changing those or the text below, and commit the
 * result. Needs Node 22.18 or later (it imports TypeScript) and Playwright's Chromium.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import {
  brand,
  CATEGORICAL_COLORS,
  divider,
  ink,
  logo,
  radius,
  shadow,
  surface,
  text,
  typography,
} from "../src/theme/tokens.ts";
import { mark, svg } from "./logo-svg.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** One unit is one pixel at the width the README of a desktop browser has. */
const WIDTH = 920;
const COLUMN = 156;
const GAP = 20;
const DISC = 48;

const THEMES = {
  light: {
    ground: surface.light.default,
    paper: surface.light.paper,
    text: text.light.primary,
    muted: text.light.secondary,
    line: divider.light,
    accent: brand.primary,
    onAccent: ink.light,
    sheet: logo.sheet.light,
  },
  dark: {
    ground: surface.dark.default,
    paper: surface.dark.paper,
    text: text.dark.primary,
    muted: text.dark.secondary,
    line: divider.dark,
    accent: brand.primaryLight,
    onAccent: ink.dark,
    sheet: logo.sheet.dark,
  },
};

/**
 * Tags keep their colour in both themes, as in the app. The ink is what `inkOn()`
 * (src/lib/color.ts) answers for the fill; that module cannot be imported here.
 */
const TAGS = {
  inbox: { name: "Inbox", fill: CATEGORICAL_COLORS[6], ink: ink.dark },
  analyse: { name: "analyse", fill: CATEGORICAL_COLORS[8], ink: ink.light },
  tax: { name: "Tax", fill: CATEGORICAL_COLORS[3], ink: ink.dark },
};

/** A token with some transparency: `share` in percent. */
const thin = (color, share) => `color-mix(in srgb, ${color} ${share}%, transparent)`;

const icon = (name, size = 16) => {
  const file = `frontend/node_modules/@material-symbols/svg-400/outlined/${name}.svg`;
  const d = fs.readFileSync(path.join(root, file), "utf-8").match(/<path d="([^"]+)"/)[1];
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 -960 960 960"><path fill="currentColor" d="${d}"/></svg>`;
};

const tag = ({ name, fill, ink: color }, gone = false) =>
  gone
    ? `<span class="tag gone">${name}</span>`
    : `<span class="tag" style="background:${fill};color:${color}">${name}</span>`;

const arrowHead = `<svg class="head" width="8" height="10" viewBox="0 0 8 10"><path fill="currentColor" d="M0 0 8 5 0 10Z"/></svg>`;

/** The line from one step to the next, with what is handed over on it. */
const link = (label = "") => `<div class="link"><span>${label}</span>${arrowHead}</div>`;

const step = ({ number, symbol, who, title, body, hands, mine = false }) => `
  <section class="step${mine ? " mine" : ""}">
    <div class="top">
      <div class="disc">${icon(symbol, 24)}<b>${number}</b></div>
      ${hands === undefined ? "" : link(hands)}
    </div>
    <small>${who}</small>
    <h2>${title}</h2>
    <p>${body}</p>
  </section>`;

const field = (symbol, value, was) =>
  `<li${value ? "" : ' class="empty"'}>${icon(symbol, 14)}${was ? `<s>${was}</s>` : ""}<span${was ? ' class="changed"' : ""}>${value || "not set"}</span>${was ? icon("edit", 13) : ""}</li>`;

const doc = ({ title, correspondent, type, typeWas, tags, open = false }) => `
  <article class="doc${open ? " open" : ""}">
    <h3>${title}</h3>
    <ul>${field("person", correspondent)}${field("description", type, typeWas)}</ul>
    <div class="tags">${tags}</div>
  </article>`;

const invoice = { title: "Invoice 2026-114", correspondent: "Meridian Publishing" };

const page = (theme) => `<!doctype html>
<style>
  @font-face {
    font-family: "Inter Variable";
    font-weight: 100 900;
    src: url("data:font/woff2;base64,${font}") format("woff2");
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { background: transparent; }
  body { width: ${WIDTH}px; font-family: ${typography.fontFamily}; color: ${theme.text}; }
  main {
    padding: 22px ${(WIDTH - 5 * COLUMN - 4 * GAP) / 2}px 26px;
    border: 1px solid ${theme.line};
    border-radius: ${radius.surface}px;
    background: ${theme.ground};
  }
  .row { display: grid; grid-template-columns: repeat(5, ${COLUMN}px); column-gap: ${GAP}px; }
  .icon { flex: none; }

  /* Who does it: nobody for the first three steps, somebody in this app for the last two. */
  .group {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 30px;
    border-bottom: 2px solid ${theme.line};
    font-size: 12.5px;
    font-weight: 600;
    color: ${theme.muted};
  }
  .group.auto { grid-column: span 3; }
  .group.app { grid-column: span 2; border-color: ${theme.accent}; color: ${theme.accent}; }
  .group.app svg { height: 20px; }

  .steps { margin-top: 20px; }
  .top { position: relative; height: ${DISC}px; }
  .disc {
    position: relative;
    display: grid;
    place-items: center;
    width: ${DISC}px;
    height: ${DISC}px;
    border: 1.5px solid ${theme.line};
    border-radius: 50%;
    background: ${theme.paper};
    color: ${theme.muted};
  }
  .disc b {
    position: absolute;
    top: -5px;
    left: -5px;
    display: grid;
    place-items: center;
    width: 19px;
    height: 19px;
    border-radius: 50%;
    background: ${theme.muted};
    color: ${theme.ground};
    font-size: 11px;
    font-weight: 700;
  }
  .mine .disc { border-color: ${theme.accent}; background: ${theme.accent}; color: ${theme.onAccent}; }
  .mine .disc b { background: ${theme.ground}; color: ${theme.accent}; box-shadow: 0 0 0 1.5px ${theme.accent}; }
  .link {
    position: absolute;
    top: ${DISC / 2 - 1}px;
    left: ${DISC + 8}px;
    width: ${COLUMN + GAP - DISC - 16}px;
    border-top: 1.5px solid ${theme.muted};
    color: ${theme.muted};
  }
  .link .head { position: absolute; top: -5.75px; right: -1px; }
  .link > span {
    position: absolute;
    left: 0;
    right: 8px;
    bottom: 5px;
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 500;
    white-space: nowrap;
  }
  small {
    display: block;
    margin-top: 14px;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: ${theme.muted};
  }
  .mine small { color: ${theme.accent}; }
  h2 {
    margin-top: 3px;
    font-size: 15.5px;
    font-weight: ${typography.headingWeight};
    letter-spacing: ${typography.headingTracking};
  }
  p { margin-top: 5px; font-size: 12.5px; line-height: 1.45; color: ${theme.muted}; text-wrap: pretty; }

  /* What the document looks like after each step. */
  .docs { position: relative; margin-top: 18px; row-gap: 8px; }
  .where {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: ${theme.muted};
  }
  .where.server { grid-column: 2 / span 4; }
  /* Four of the five are the same document in Paperless-ngx. */
  .band {
    position: absolute;
    inset: -10px -12px -12px ${COLUMN + GAP - 12}px;
    border: 1px solid ${theme.line};
    border-radius: ${radius.surface}px;
    background: ${thin(theme.muted, 8)};
  }
  .docs > :not(.band) { position: relative; }
  .file, .doc {
    min-height: 118px;
    padding: 11px 10px 12px;
    border-radius: ${radius.control}px;
    font-size: 11.5px;
  }
  .file {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 6px;
    border: 1.5px dashed ${theme.line};
    color: ${theme.muted};
  }
  .file b { font-weight: 600; color: ${theme.text}; }
  .doc { background: ${theme.paper}; box-shadow: 0 0 0 1px ${theme.line}, ${shadow.low}; }
  .doc.open { box-shadow: 0 0 0 2px ${theme.accent}, ${shadow.mid}; }
  h3 { font-size: 12.5px; font-weight: 600; white-space: nowrap; }
  ul { margin-top: 7px; list-style: none; }
  li { display: flex; align-items: center; gap: 5px; height: 20px; color: ${theme.muted}; white-space: nowrap; }
  li span { color: ${theme.text}; }
  li.empty span { color: ${theme.muted}; opacity: 0.75; }
  li s { opacity: 0.8; }
  li .changed { font-weight: 600; color: ${theme.accent}; }
  li .changed + .icon { color: ${theme.accent}; }
  .tags { display: flex; gap: 4px; margin-top: 9px; }
  .tag {
    height: 20px;
    padding: 0 6px;
    border-radius: ${radius.chip}px;
    font-size: 11px;
    font-weight: 600;
    line-height: 20px;
  }
  .tag.gone {
    border: 1px dashed ${theme.muted};
    background: none;
    color: ${theme.muted};
    font-weight: 500;
    line-height: 18px;
    text-decoration: line-through;
    opacity: 0.8;
  }

  /* Back from the fourth step to the third. */
  .again {
    grid-column: 3 / span 2;
    height: 34px;
    margin: 0 ${COLUMN / 2}px 2px;
    border: 1.5px dashed ${theme.accent};
    border-top: 0;
    border-radius: 0 0 ${radius.surface}px ${radius.surface}px;
    color: ${theme.accent};
  }
  .again .head { position: absolute; top: -3px; left: -5.75px; transform: rotate(-90deg); }
  .again span {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 4px;
    height: 100%;
    padding-bottom: 4px;
    font-size: 11.5px;
    font-weight: 600;
  }
  .note { align-self: center; font-size: 11.5px; line-height: 1.4; color: ${theme.muted}; }
</style>
<main>
  <div class="row">
    <div class="group auto">Without you</div>
    <div class="group app">${svg(mark({ sheet: theme.sheet }))}You, in Simple Paperless</div>
  </div>
  <div class="row steps">
    ${step({
      number: 1,
      symbol: "scanner",
      who: "Scanner",
      title: "Scan",
      body: "The scanner saves the paper as a file in a network folder.",
      hands: `${icon("folder", 14)}network folder`,
    })}
    ${step({
      number: 2,
      symbol: "dns",
      who: "Paperless-ngx",
      title: "Take in",
      body: "Reads the text and adds two tags: the inbox, and the one the AI tool waits for.",
      hands: tag(TAGS.analyse),
    })}
    ${step({
      number: 3,
      symbol: "wand_stars",
      who: "Paperless-AI",
      title: "Analyse",
      body: "Fills in title, correspondent, type and tags, then takes its own tag off.",
      hands: tag(TAGS.inbox),
    })}
    ${step({
      number: 4,
      symbol: "person",
      who: "You",
      title: "Check and correct",
      body: "Filter by Inbox, look at the preview beside the list, correct what is wrong.",
      hands: "",
      mine: true,
    })}
    ${step({
      number: 5,
      symbol: "outbox",
      who: "You",
      title: "Remove from inbox",
      body: "One button. The document leaves the inbox, and the next one opens.",
      mine: true,
    })}
  </div>
  <div class="row docs">
    <div class="band"></div>
    <div class="where">${icon("folder", 14)}Network folder</div>
    <div class="where server">${icon("dns", 14)}The document in Paperless-ngx, after each step</div>
    <div class="file">${icon("picture_as_pdf", 28)}<b>scan_0042.pdf</b></div>
    ${doc({ title: "scan_0042", tags: tag(TAGS.inbox) + tag(TAGS.analyse) })}
    ${doc({ ...invoice, type: "Letter", tags: tag(TAGS.inbox) + tag(TAGS.tax) + tag(TAGS.analyse, true) })}
    ${doc({ ...invoice, type: "Invoice", typeWas: "Letter", tags: tag(TAGS.inbox) + tag(TAGS.tax), open: true })}
    ${doc({ ...invoice, type: "Invoice", tags: tag(TAGS.tax) + tag(TAGS.inbox, true) })}
    <div class="again">${arrowHead}<span>${icon("wand_stars", 15)}Analyse again</span></div>
    <div class="note">Archived, and found in its virtual folders.</div>
  </div>
</main>`;

const font = fs
  .readFileSync(
    path.join(root, "frontend/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"),
  )
  .toString("base64");

const browser = await chromium.launch();
for (const [mode, file] of [
  ["light", "docs/workflow.png"],
  ["dark", "docs/workflow-dark.png"],
]) {
  const tab = await browser.newPage({ viewport: { width: WIDTH, height: 600 }, deviceScaleFactor: 2 });
  await tab.setContent(page(THEMES[mode]));
  await tab.evaluate("document.fonts.ready.then(() => true)");
  // Without a background, so that the rounded corners show the page of the README.
  await tab.locator("main").screenshot({ path: path.join(root, file), omitBackground: true });
  await tab.close();
}
await browser.close();
