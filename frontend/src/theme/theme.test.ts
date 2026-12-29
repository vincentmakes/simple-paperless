import { getContrastRatio } from "@mui/material/styles";
import { contrastRatio, inkOn, TEXT_CONTRAST_MIN, washOn } from "@/lib/color";
import { buildTheme, CATEGORICAL_COLORS, categoricalColor, STATUS_COLORS, type ThemeMode } from ".";

describe.each<ThemeMode>(["light", "dark"])("%s theme", (mode) => {
  const { palette } = buildTheme(mode);

  it.each(["primary", "success", "warning", "error", "info"] as const)(
    "%s reads on the paper, the page and under its own ink",
    (name) => {
      const color = palette[name];
      expect(contrastRatio(color.main, palette.background.paper)).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
      expect(contrastRatio(color.main, palette.background.default)).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
      if (color.contrastText.startsWith("#")) {
        expect(contrastRatio(color.contrastText, color.main)).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
      }
    },
  );

  it('gives "Remove from inbox" an ink that reads on its green, also under the mouse', () => {
    const { main, dark, contrastText } = palette.success;
    expect(contrastText).toBe(inkOn(main));
    expect(contrastRatio(contrastText, main)).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
    expect(getContrastRatio(contrastText, dark)).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
  });

  it("keeps both text colours readable on paper, page and any wash", () => {
    const grounds = [
      palette.background.paper,
      palette.background.default,
      ...CATEGORICAL_COLORS.map((c) => washOn(c, mode)),
      ...Object.values(STATUS_COLORS[mode]).map((c) => washOn(c, mode)),
    ];
    for (const ground of grounds) {
      expect(contrastRatio(palette.text.primary, ground)).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
      expect(contrastRatio(palette.text.secondary, ground)).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
    }
  });
});

it("cycles through the categorical palette, whatever the index", () => {
  const n = CATEGORICAL_COLORS.length;
  expect(new Set(CATEGORICAL_COLORS).size).toBe(n);
  expect(categoricalColor(n + 1)).toBe(CATEGORICAL_COLORS[1]);
  expect(categoricalColor(-1)).toBe(CATEGORICAL_COLORS[n - 1]);
});
