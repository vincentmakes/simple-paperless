/** The logo as SVG text, for the scripts that draw it outside the app. */
import { LOGO } from "../src/components/logo.ts";
import { brand, ink } from "../src/theme/tokens.ts";

export const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO.viewBox}">\n${body}</svg>\n`;

/** `sheet` is the colour of the page, `detail` that of the leaf on it. */
export const mark = (sheet, detail) => `  <path fill="${sheet}" d="${LOGO.sheet}"/>
  <path fill="${brand.primaryLight}" d="${LOGO.fold}"/>
  <path fill="${detail}" d="${LOGO.leaf}"/>
  <path fill="none" stroke="${sheet}" stroke-width="${LOGO.stemWidth}" stroke-linecap="round" d="${LOGO.stem}"/>
`;

/** The mark on nothing. It holds on light and on dark ground. */
export const plainLogo = svg(mark(brand.primary, ink.light));
/** The mark for a ground in the brand's own colour. */
export const invertedLogo = svg(mark(ink.light, brand.primary));
