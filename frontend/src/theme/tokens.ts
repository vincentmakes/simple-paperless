/**
 * Design tokens: the single source of truth for colour, spacing, radius, type
 * and layout sizes. No raw hex colour appears anywhere else in `src/`.
 *
 * Names say what a value is for, not what it looks like. Everything that has
 * to read on both papers comes as a `{ light, dark }` pair.
 */

export type ThemeMode = "light" | "dark";

// ── Colour ───────────────────────────────────────────────────────────────

export const brand = {
  /** Teal green. Reads as text on the light paper and carries white ink. */
  primary: "#0f766e",
  /** The lighter step the dark theme uses, for the same job on dark paper. */
  primaryLight: "#5fd0c2",
} as const;

export const surface = {
  light: { default: "#f5f8f7", paper: "#ffffff" },
  dark: { default: "#0e1312", paper: "#171e1d" },
} as const;

export const text = {
  light: { primary: "#16211f", secondary: "#52625e" },
  dark: { primary: "#e7eeec", secondary: "#a1b1ad" },
} as const;

export const divider = { light: "#dfe7e4", dark: "#2b3634" } as const;

/** The two inks for text on a fill the app paints itself. See `inkOn`. */
export const ink = { dark: "#000000", light: "#ffffff" } as const;

/**
 * The logo. Its leaf is the light teal everywhere. That is the primary colour on
 * dark paper, so the document takes the ink there: the two have to stay apart.
 */
export const logo = {
  leaf: brand.primaryLight,
  /** By ground: light paper, dark paper, a fill in the brand's own colour. */
  sheet: { light: brand.primary, dark: text.dark.primary, onBrand: ink.light },
} as const;

export const STATUS_COLORS = {
  light: {
    success: "#15803d",
    warning: "#b45309",
    error: "#c0362c",
    info: "#1c6ea4",
    neutral: "#5b6b75",
  },
  dark: {
    success: "#63c98c",
    warning: "#f0b454",
    error: "#f28b80",
    info: "#7dbdea",
    neutral: "#9caab3",
  },
} as const;

/** For things without a colour of their own. Neighbours are far apart in hue. */
export const CATEGORICAL_COLORS = [
  "#0f766e", // teal
  "#c2571a", // rust
  "#4f5fc4", // indigo
  "#b8860b", // ochre
  "#a63d7a", // plum
  "#3f7d3a", // leaf
  "#2b7fb8", // blue
  "#c0453f", // brick
  "#7a52b3", // violet
  "#6b7a1f", // olive
  "#0e8aa0", // cyan
  "#8a5a3c", // umber
] as const;

export function categoricalColor(index: number): string {
  const n = CATEGORICAL_COLORS.length;
  return CATEGORICAL_COLORS[((Math.trunc(index) % n) + n) % n];
}

/** Offered when a tag is given a colour: the ones above, then their pastels. */
export const TAG_SWATCHES = [
  ...CATEGORICAL_COLORS,
  "#99d5ce", // teal
  "#f4b28f", // rust
  "#b3bcf0", // indigo
  "#f2d479", // ochre
  "#e9b1d2", // plum
  "#aed8a6", // leaf
  "#a6cee3", // blue
  "#f5aca8", // brick
  "#cfb8ec", // violet
  "#d5dd94", // olive
  "#d5dbe0", // grey
  "#5b6b75", // slate
] as const;

/** Soft, wide shadows: `low` rests on the page, `high` floats above it. */
export const shadow = {
  low: "0 1px 2px rgba(15, 35, 32, 0.06), 0 1px 3px rgba(15, 35, 32, 0.08)",
  mid: "0 2px 6px rgba(15, 35, 32, 0.07), 0 8px 24px rgba(15, 35, 32, 0.10)",
  high: "0 4px 12px rgba(15, 35, 32, 0.10), 0 16px 48px rgba(15, 35, 32, 0.18)",
} as const;

// ── Space, shape, icons ──────────────────────────────────────────────────

/** Aliases for the 8px spacing unit, usable in any `sx` spacing prop. */
export const spacing = { xs: 0.5, sm: 1, md: 2, lg: 3, xl: 4 } as const;

export const radius = {
  chip: 6,
  /** Buttons, fields, menus. */
  control: 8,
  /** Cards, dialogs, sheets. */
  surface: 12,
  pill: 999,
} as const;

export const iconSize = { xs: 16, sm: 18, md: 20, lg: 24, xl: 32, hero: 40 } as const;

// ── Type ─────────────────────────────────────────────────────────────────

export const typography = {
  fontFamily: '"Inter Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontFamilyMono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  headingWeight: 600,
  headingTracking: "-0.015em",
} as const;

// ── Motion ───────────────────────────────────────────────────────────────

export const motion = { fast: 150, standard: 200 } as const;

// ── Layout ───────────────────────────────────────────────────────────────

export const layout = {
  appBarHeight: 56,
  bottomNavHeight: 60,
  sidebarWidth: 288,
  sidebarCollapsedWidth: 52,
  /** Preview at the right edge of the window, by breakpoint. */
  previewPanelWidth: { sm: 560, lg: 640 },
  /** Reading width of settings-like pages. */
  contentMaxWidth: 760,
  touchTarget: 44,
  gridRowHeight: 44,
  gridRowHeightPhone: 76,
  gridFontSize: 13.5,
  /** At each side of a cell, the grid's transparent border of 1 px included. */
  gridCellPadding: 12,
  gridGroupHeaderHeight: 40,
  /** How far each level of a tree is moved in; levels below `max` stay where that one is. */
  treeIndent: { phone: 12, desktop: 20, max: 4 },
} as const;
