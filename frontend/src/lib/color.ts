import { ink, surface, type ThemeMode } from "@/theme/tokens";

type Rgb = readonly [number, number, number];

/** The contrast body text must reach on what it sits on (WCAG AA). */
export const TEXT_CONTRAST_MIN = 4.5;

function parseHex(value: unknown): Rgb | null {
  if (typeof value !== "string") return null;
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const hex = match[1].length === 3 ? match[1].replace(/./g, "$&$&") : match[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

/** True for an opaque `#rgb` / `#rrggbb` colour. */
export function isHexColor(value: unknown): value is string {
  return parseHex(value) !== null;
}

function luminance([r, g, b]: Rgb): number {
  const [lr, lg, lb] = [r, g, b].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

/** WCAG contrast ratio, 1 to 21. An invalid colour contrasts with nothing: 1. */
export function contrastRatio(a: string, b: string): number {
  const [rgbA, rgbB] = [parseHex(a), parseHex(b)];
  if (!rgbA || !rgbB) return 1;
  const [la, lb] = [luminance(rgbA), luminance(rgbB)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Text colour for a fill the app paints itself: white where it reaches AA,
 * black otherwise. One of the two always reaches it. A value that is not an
 * opaque colour has no ink of its own and answers `"inherit"`.
 */
export function inkOn(fill: string): string {
  if (!isHexColor(fill)) return "inherit";
  return contrastRatio(ink.light, fill) >= TEXT_CONTRAST_MIN ? ink.light : ink.dark;
}

const WASH_STRENGTH: Record<ThemeMode, number> = { light: 0.12, dark: 0.22 };

/**
 * A soft tint of a colour for a subtle background in the given theme. Opaque,
 * and close enough to the paper that the theme's text colours stay readable
 * on it. An invalid colour yields the plain paper.
 */
export function washOn(color: string, mode: ThemeMode): string {
  const paper = parseHex(surface[mode].paper) as Rgb;
  const rgb = parseHex(color) ?? paper;
  const k = WASH_STRENGTH[mode];
  return toHex(rgb.map((c, i) => c * k + paper[i] * (1 - k)) as unknown as Rgb);
}
