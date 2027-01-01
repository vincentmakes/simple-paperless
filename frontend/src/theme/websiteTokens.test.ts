import fs from "node:fs";
import { contrastRatio, inkOn, TEXT_CONTRAST_MIN, washOn } from "@/lib/color";
import { CATEGORICAL_COLORS, type ThemeMode } from "./tokens";
import { hue, TAG_COLORS, tagInk, wash, websiteTokens } from "../../scripts/website-tokens";

const MODES: ThemeMode[] = ["light", "dark"];

/** The variables of one theme, read from the style sheet as a browser does. */
function variables(mode: ThemeMode): Record<string, string> {
  const blocks = websiteTokens().split(/^@media /m);
  const read = (block: string) =>
    Object.fromEntries([...block.matchAll(/^ +([\w-]+): (.+);$/gm)].map((match) => [match[1], match[2]]));
  return { ...read(blocks[0]), ...(mode === "dark" ? read(blocks[1]) : {}) };
}

// After a change to the tokens: npm run gen:website.
it("has the same tokens in the website's style sheet", () => {
  expect(fs.readFileSync("../website/css/tokens.css", "utf-8")).toBe(websiteTokens());
});

it("tints the website's cards as the app does", () => {
  for (const color of CATEGORICAL_COLORS) {
    for (const mode of MODES) expect(wash(color, mode)).toBe(washOn(color, mode));
  }
});

it("has the same dark theme for the system's setting and for the visitor's choice", () => {
  const [, chosen, system] = websiteTokens().split(/^@media .+\n.+\n/m);
  expect(chosen).toContain("color-scheme: dark;");
  expect(system.trim()).toBe(chosen.trim());
});

it.each(MODES)("can be read on every ground of the %s website", (mode) => {
  const colors = variables(mode);
  for (const ground of ["--ground", "--paper", "--brand-wash"]) {
    for (const words of ["--text", "--muted", "--accent"]) {
      expect(contrastRatio(colors[words], colors[ground])).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
    }
  }
  expect(contrastRatio(colors["--on-accent"], colors["--accent"])).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
  expect(contrastRatio(colors["--ink-light"], colors["--band"])).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
});

it.each(MODES)("shows the icons of the features on their washes in the %s theme", (mode) => {
  const colors = variables(mode);
  CATEGORICAL_COLORS.forEach((color, i) => {
    const icon = colors[`--hue-${i + 1}`];
    expect(icon).toBe(hue(color, mode));
    expect(contrastRatio(icon, colors[`--wash-${i + 1}`])).toBeGreaterThanOrEqual(3);
  });
});

it("writes on the website's tags in the app's ink", () => {
  for (const color of [...Object.values(TAG_COLORS), ...CATEGORICAL_COLORS]) {
    expect(tagInk(color)).toBe(inkOn(color));
    expect(contrastRatio(tagInk(color), color)).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
  }
});
