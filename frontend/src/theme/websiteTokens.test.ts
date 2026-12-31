import fs from "node:fs";
import { contrastRatio, inkOn, TEXT_CONTRAST_MIN, washOn } from "@/lib/color";
import { CATEGORICAL_COLORS } from "./tokens";
import { TAG_COLORS, tagInk, wash, websiteTokens } from "../../scripts/website-tokens";

// After a change to the tokens: npm run gen:website.
it("has the same tokens in the website's style sheet", () => {
  expect(fs.readFileSync("../website/css/tokens.css", "utf-8")).toBe(websiteTokens());
});

it("tints the website's cards as the app does", () => {
  for (const color of CATEGORICAL_COLORS) expect(wash(color)).toBe(washOn(color, "light"));
});

it("writes on the website's tags in the app's ink", () => {
  for (const color of [...Object.values(TAG_COLORS), ...CATEGORICAL_COLORS]) {
    expect(tagInk(color)).toBe(inkOn(color));
    expect(contrastRatio(tagInk(color), color)).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
  }
});
