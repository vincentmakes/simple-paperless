import { barWidths } from "./barWidths";

it("asks for more room only while Out of inbox is among the actions", () => {
  expect(barWidths(false)).toEqual({ iconsOnlyUpTo: 757, besidePreview: 461 });
  expect(barWidths(true)).toEqual({ iconsOnlyUpTo: 907, besidePreview: 505 });
});
