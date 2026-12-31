import { dateColumnWidth } from "./dateColumnWidth";
import { MAX_COLUMN_WIDTH } from "./prefs";

const widthIn = (locale: string) => {
  const { format } = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  return dateColumnWidth((isoDate) => format(new Date(`${isoDate}T12:00`)));
};

it.each(["en-US", "en-GB", "de", "fr", "it", "es", "pt-PT", "ko"])("stays at 120 px in %s", (locale) => {
  expect(widthIn(locale)).toBe(120);
});

// The text at its widest, as measured in Chromium, and 24 px of padding.
it.each([
  ["zh-CN", 129],
  ["pt-BR", 150],
])("has room for the longest date in %s, and not much more", (locale, needed) => {
  expect(widthIn(locale)).toBeGreaterThanOrEqual(needed);
  expect(widthIn(locale)).toBeLessThanOrEqual(needed + 12);
});

it("takes the longest month, wherever it is in the year", () => {
  const long = "28 September 2028 AD";
  const width = dateColumnWidth(() => long);
  expect(width).toBeGreaterThan(120);
  expect(dateColumnWidth((isoDate) => (isoDate.slice(5, 7) === "09" ? long : "28.01.2028"))).toBe(width);
});

it("ends where a column can be dragged to", () => {
  expect(dateColumnWidth(() => "年".repeat(500))).toBe(MAX_COLUMN_WIDTH);
});
