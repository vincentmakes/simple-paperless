/**
 * The design tokens as CSS variables, for the website (website/css/tokens.css).
 * `gen-website.mjs` writes the file; `src/theme/websiteTokens.test.ts` compares it
 * with this and fails when one of them has changed alone.
 *
 * The website has one theme, in the colours of docs/social-preview.png: bands in the
 * brand's teal, and the app's light paper between them.
 */
import {
  brand,
  CATEGORICAL_COLORS,
  divider,
  ink,
  layout,
  motion,
  radius,
  shadow,
  STATUS_COLORS,
  surface,
  text,
  typography,
} from "../src/theme/tokens.ts";

const WASH_STRENGTH = 0.12;

/**
 * What `washOn()` (src/lib/color.ts) answers for the light theme. That module cannot
 * be imported by a script, because it uses the `@/` alias; the test holds the two together.
 */
export function wash(color: string): string {
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const paper = channels(surface.light.paper);
  return `#${channels(color)
    .map((c, i) =>
      Math.round(c * WASH_STRENGTH + paper[i] * (1 - WASH_STRENGTH))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** What `inkOn()` of the same module answers. Copied, and held together, for the same reason. */
export function tagInk(fill: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(fill.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (luminance + 0.05) >= 4.5 ? ink.light : ink.dark;
}

/**
 * The tags that the website draws, in the colours they have in the demo archive
 * (`TAGS` in backend/fake_paperless/seed.py), so that they match the screenshots.
 */
export const TAG_COLORS = {
  inbox: "#e3a21a",
  home: "#a6cee3",
  internet: "#3f8f87",
  money: "#2b4c7e",
  bank: "#0b7285",
  taxes: "#8c510a",
  "tax-2025": "#e31a1c",
};

const values: Record<string, string> = {
  "--brand": brand.primary,
  "--brand-light": brand.primaryLight,
  "--brand-wash": wash(brand.primary),
  "--ink-dark": ink.dark,
  "--ink-light": ink.light,
  "--ground": surface.light.default,
  "--paper": surface.light.paper,
  "--text": text.light.primary,
  "--muted": text.light.secondary,
  "--line": divider.light,
  "--success": STATUS_COLORS.light.success,
  // For the icons of the features, each with its tint.
  ...Object.fromEntries(
    CATEGORICAL_COLORS.flatMap((color, i) => [
      [`--hue-${i + 1}`, color],
      [`--wash-${i + 1}`, wash(color)],
    ]),
  ),
  ...Object.fromEntries(
    Object.entries(TAG_COLORS).flatMap(([name, color]) => [
      [`--tag-${name}`, color],
      [`--tag-${name}-ink`, tagInk(color)],
    ]),
  ),
  "--radius-chip": `${radius.chip}px`,
  "--radius-control": `${radius.control}px`,
  "--radius-surface": `${radius.surface}px`,
  "--radius-pill": `${radius.pill}px`,
  "--shadow-low": shadow.low,
  "--shadow-mid": shadow.mid,
  "--shadow-high": shadow.high,
  "--font": typography.fontFamily,
  "--font-mono": typography.fontFamilyMono,
  "--tracking": typography.headingTracking,
  "--fast": `${motion.fast}ms`,
  "--standard": `${motion.standard}ms`,
  "--touch": `${layout.touchTarget}px`,
};

export function websiteTokens(): string {
  const lines = Object.entries(values).map(([name, value]) => `  ${name}: ${value};\n`);
  return `/* Generated from frontend/src/theme/tokens.ts by \`npm run gen:website\`. Do not edit. */\n
:root {\n${lines.join("")}}\n`;
}
