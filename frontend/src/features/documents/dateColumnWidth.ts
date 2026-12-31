import { formatDate } from "@/lib/dates";
import { layout } from "@/theme";
import { MAX_COLUMN_WIDTH } from "./prefs";

/** Enough for "May 30, 2028" and "30.05.2028", and for the headings with their arrow. */
const USUAL_WIDTH = 120;
/** Characters that fill a square: Chinese, Japanese, Korean, and the full-width forms of others. */
const SQUARE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\uFF01-\uFF60]/u;
const NARROW = /[\s\p{Punctuation}]/u;
/** Widths in em. The last two fit Inter, measured in Chromium with every date of a year in 21 languages. */
const EM = { square: 1, narrow: 0.3, other: 0.6 };
/** Pixels, for what the estimate is short by. */
const SLACK = 1;

/** By the kinds of its characters, not measured: the font may not be there yet. */
const estimate = (text: string) =>
  [...text].reduce(
    (sum, c) => sum + (SQUARE.test(c) ? EM.square : NARROW.test(c) ? EM.narrow : EM.other),
    0,
  ) * layout.gridFontSize;

/**
 * How wide a column of dates is as long as the user has not given it a width: enough for the longest
 * date of the current language, since "2026年12月1…" does not say which day it was.
 * `format` is what the cells write their dates with.
 */
export function dateColumnWidth(format: (isoDate: string) => string = formatDate): number {
  // The names of the months differ in length. Every month has a 28th, and all digits are as wide.
  const dates = Array.from({ length: 12 }, (_, i) => format(`2028-${String(i + 1).padStart(2, "0")}-28`));
  const needed = Math.ceil(Math.max(...dates.map(estimate))) + 2 * layout.gridCellPadding + SLACK;
  return Math.min(Math.max(needed, USUAL_WIDTH), MAX_COLUMN_WIDTH);
}
