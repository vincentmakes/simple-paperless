import { barWidths } from "./barWidths";

it("asks for more room only while Out of inbox is among the actions", () => {
  expect(barWidths(false)).toEqual({ iconsOnlyUpTo: 700, besidePreview: 340 });
  expect(barWidths(true)).toEqual({ iconsOnlyUpTo: 830, besidePreview: 464 });
});
