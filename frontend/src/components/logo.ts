/**
 * The logo's shapes, shared by `LogoMark` and the scripts that draw it outside
 * the app (`scripts/logo-svg.mjs`).
 */
export const LOGO = {
  viewBox: "0 0 48 48",
  /** The sheet as a thick outline with a folded corner; it stops short of the leaf. */
  outline:
    "M16.2 42H7.5A5.5 5.5 0 0 1 2 36.5v-30A5.5 5.5 0 0 1 7.5 1H27.4a5 5 0 0 1 3.5 1.45l8.1 8.1a5 5 0 0 1 1.5 3.55v4.5l-3.6.4v-5.2h-7.7a1.8 1.8 0 0 1-1.8-1.8V4.6H7.6a2 2 0 0 0-2 2v29.8a2 2 0 0 0 2 2h7.9q.2 1.8.7 3.6Z",
  /** What the outline encloses. Its lower right corner lies under the leaf. */
  page: "M7.6 4H28v9h9.1V22C29 24.5 20.5 28.5 18.6 38.7H7.6A2.5 2.5 0 0 1 5.1 36.2V6.5A2.5 2.5 0 0 1 7.6 4Z",
  lines: "M10.9 11.9h11.8M10.9 17.8h19.5M10.9 23.7h8.6",
  lineWidth: 3.2,
  /** The text is paler than the outline around it, whose colour it has. */
  lineOpacity: 0.45,
  /** One path: the vein is a cut in it, which shows the ground. */
  leaf: "M45.3 20.2q.4 0 .4.4C45.8 34 39.5 42 29.5 43.1c-4.3.5-6.8 1-8.4 3.9C20.7 39.5 26.5 31.3 37.7 27.1C28 29.2 20.7 35.5 19.1 43.1C15.5 33 21 20.7 45.3 20.2Z",
} as const;

/** Below this size in px the three lines run together, so the small form has none. */
export const LOGO_SMALL_BELOW = 24;

/**
 * How the shapes are drawn at a size. The small form is the same drawing without
 * the lines, and with a stroke on the outline that thickens it: at 16 px it would
 * be hardly more than one pixel wide.
 */
export function logoForm(size: number) {
  const small = size < LOGO_SMALL_BELOW;
  return { hasLines: !small, outlineStroke: small ? 1.4 : 0 };
}
