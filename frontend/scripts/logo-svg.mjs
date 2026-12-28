/** The logo as SVG text, for the scripts that draw it outside the app. */
import { LOGO, logoForm } from "../src/components/logo.ts";
import { WORDMARK } from "../src/components/wordmark.ts";
import { brand, ink, logo } from "../src/theme/tokens.ts";

export const svg = (body, viewBox = LOGO.viewBox) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">\n${body}</svg>\n`;

/**
 * The leaf always has the light teal; `sheet` is the colour of the document and
 * `page` what fills it, if anything. `size` in px chooses the form.
 */
export function mark({ sheet, page, size = Infinity }) {
  const { hasLines, outlineStroke } = logoForm(size);
  const stroke = outlineStroke
    ? ` stroke="${sheet}" stroke-width="${outlineStroke}" stroke-linejoin="round"`
    : "";
  return [
    page && `<path fill="${page}" d="${LOGO.page}"/>`,
    `<path fill="${sheet}"${stroke} d="${LOGO.outline}"/>`,
    hasLines &&
      `<path fill="none" stroke="${sheet}" stroke-opacity="${LOGO.lineOpacity}" stroke-width="${LOGO.lineWidth}" stroke-linecap="round" d="${LOGO.lines}"/>`,
    `<path fill="${logo.leaf}" d="${LOGO.leaf}"/>`,
  ]
    .filter(Boolean)
    .map((path) => `  ${path}\n`)
    .join("");
}

const word = (color, d) => `    <path fill="${color}" stroke="${color}" d="${d}"/>\n`;

/** The mark with the name beside it, in two lines, for a ground of one kind. */
const lockup = (sheet) =>
  svg(
    `${mark({ sheet })}  <g stroke-width="${WORDMARK.strokeWidth}" stroke-linejoin="round">
${word(sheet, WORDMARK.simple)}${word(logo.leaf, WORDMARK.paperless)}  </g>
`,
    WORDMARK.viewBox,
  );

/** With a white page, so that it holds on light and on dark ground. */
const onAnyGround = { sheet: brand.primary, page: ink.light };
export const plainLogo = svg(mark(onAnyGround));
/** For the tab of a browser, where it is 16 px wide. */
export const favicon = svg(mark({ ...onAnyGround, size: 16 }));

export const lockupOnLight = lockup(logo.sheet.light);
export const lockupOnDark = lockup(logo.sheet.dark);
/** For a ground in the brand's own colour. */
export const lockupOnBrand = lockup(logo.sheet.onBrand);
