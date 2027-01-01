/**
 * The design tokens as CSS variables, for the website (website/css/tokens.css).
 * `gen-website.mjs` writes the file; `src/theme/websiteTokens.test.ts` compares it
 * with this and fails when one of them has changed alone.
 *
 * The website has the app's two themes: bands in the brand's teal, as in
 * docs/social-preview.png, and the app's light or dark paper between them.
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
  type ThemeMode,
  typography,
} from "../src/theme/tokens.ts";

const WASH_STRENGTH: Record<ThemeMode, number> = { light: 0.12, dark: 0.22 };

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `color` laid over `ground` with the given strength, 0 to 1. */
function mix(color: string, ground: string, strength: number): string {
  const under = channels(ground);
  return `#${channels(color)
    .map((c, i) =>
      Math.round(c * strength + under[i] * (1 - strength))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/**
 * What `washOn()` (src/lib/color.ts) answers. That module cannot be imported by a
 * script, because it uses the `@/` alias; the test holds the two together.
 */
export function wash(color: string, mode: ThemeMode): string {
  return mix(color, surface[mode].paper, WASH_STRENGTH[mode]);
}

function luminance(color: string): number {
  const [r, g, b] = channels(color).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** What `inkOn()` of the same module answers. Copied, and held together, for the same reason. */
export function tagInk(fill: string): string {
  return 1.05 / (luminance(fill) + 0.05) >= 4.5 ? ink.light : ink.dark;
}

/**
 * What an icon's colour reaches on its own wash. 3:1 is enough to see an icon (WCAG AA);
 * on the dark washes that still looks dull beside the light text, so more is asked there.
 */
const HUE_CONTRAST: Record<ThemeMode, number> = { light: 3, dark: 4.5 };

/**
 * A categorical colour as an icon on its wash. The colours are made as fills for both
 * papers, and most of them are too dark to be seen as a line on the dark wash, the ochre
 * a little too pale on the light one. Such a colour is moved towards the ink of the
 * theme, in small steps and no further than it has to be, so that its hue stays.
 */
export function hue(color: string, mode: ThemeMode): string {
  const ground = luminance(wash(color, mode));
  const towards = mode === "light" ? ink.dark : ink.light;
  for (let strength = 100; strength > 0; strength -= 2) {
    const step = mix(color, towards, strength / 100);
    const lights = [luminance(step), ground];
    const contrast = (Math.max(...lights) + 0.05) / (Math.min(...lights) + 0.05);
    if (contrast >= HUE_CONTRAST[mode]) return step;
  }
  return towards;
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

/**
 * The teal of the bar and the bands in the dark theme. The brand's own glares between
 * dark papers; laid over the dark ground it is the same teal, calmer, and white words
 * stand out on it more than before.
 */
const BAND_DARK = mix(brand.primary, surface.dark.default, 0.6);

/** The app's shadows are a dark teal, which vanishes on dark paper: the same shapes, in black. */
const DARK_SHADOWS = {
  "--shadow-low": inBlack(shadow.low),
  "--shadow-mid": inBlack(shadow.mid),
  "--shadow-high": inBlack(shadow.high),
};

function inBlack(value: string): string {
  return value.replace(
    /rgba\(\d+, \d+, \d+, ([\d.]+)\)/g,
    (_, strength) => `rgba(0, 0, 0, ${(Number(strength) * 3).toFixed(2)})`,
  );
}

/** What differs between the themes: both sets have the same names. */
function themed(mode: ThemeMode): Record<string, string> {
  const light = mode === "light";
  return {
    // For the parts that the browser draws, such as scrollbars.
    "color-scheme": mode,
    "--band": light ? brand.primary : BAND_DARK,
    // The glow in a band.
    "--band-glow": light ? brand.primaryLight : brand.primary,
    "--accent": light ? brand.primary : brand.primaryLight,
    "--on-accent": light ? ink.light : ink.dark,
    "--brand-wash": wash(brand.primary, mode),
    "--ground": surface[mode].default,
    "--paper": surface[mode].paper,
    "--text": text[mode].primary,
    "--muted": text[mode].secondary,
    "--line": divider[mode],
    "--success": STATUS_COLORS[mode].success,
    // For the icons of the features, each with its tint.
    ...Object.fromEntries(
      CATEGORICAL_COLORS.flatMap((color, i) => [
        [`--hue-${i + 1}`, hue(color, mode)],
        [`--wash-${i + 1}`, wash(color, mode)],
      ]),
    ),
    ...(light
      ? { "--shadow-low": shadow.low, "--shadow-mid": shadow.mid, "--shadow-high": shadow.high }
      : DARK_SHADOWS),
  };
}

const values: Record<string, string> = {
  "--brand": brand.primary,
  "--brand-light": brand.primaryLight,
  "--ink-dark": ink.dark,
  "--ink-light": ink.light,
  // The frame of a light screenshot is light in both themes, as the app in it is.
  "--window": surface.light.default,
  "--window-line": divider.light,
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
  "--font": typography.fontFamily,
  "--font-mono": typography.fontFamilyMono,
  "--tracking": typography.headingTracking,
  "--fast": `${motion.fast}ms`,
  "--standard": `${motion.standard}ms`,
  "--touch": `${layout.touchTarget}px`,
};

function rule(selector: string, entries: Record<string, string>, indent = ""): string {
  const lines = Object.entries(entries).map(([name, value]) => `${indent}  ${name}: ${value};\n`);
  return `${indent}${selector} {\n${lines.join("")}${indent}}\n`;
}

/**
 * The dark set is there twice: for the theme a visitor has chosen, and for the system's as
 * long as they have not, which then works without JavaScript too. On the screen only:
 * a printer leaves the grounds out, and light words would be lost on white paper.
 */
export function websiteTokens(): string {
  const dark = themed("dark");
  return [
    "/* Generated from frontend/src/theme/tokens.ts by `npm run gen:website`. Do not edit. */\n",
    rule(":root", { ...themed("light"), ...values }),
    `@media screen {\n${rule(':root[data-theme="dark"]', dark, "  ")}}\n`,
    `@media screen and (prefers-color-scheme: dark) {\n${rule(':root:not([data-theme="light"])', dark, "  ")}}\n`,
  ].join("\n");
}
