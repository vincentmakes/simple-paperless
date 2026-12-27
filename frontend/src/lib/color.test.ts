import { surface } from "@/theme/tokens";
import { contrastRatio, inkOn, isHexColor, washOn } from "./color";

it("computes WCAG contrast, order-independent", () => {
  expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21);
  expect(contrastRatio("#fff", "#000")).toBeCloseTo(21);
  expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  expect(contrastRatio("red", "#ffffff")).toBe(1);
});

it("gives every grey and primary an ink that reaches AA", () => {
  for (let i = 0; i < 256; i += 5) {
    const h = i.toString(16).padStart(2, "0");
    for (const fill of [`#${h}${h}${h}`, `#${h}0000`, `#00${h}00`, `#0000${h}`, `#${h}ff${h}`]) {
      expect(contrastRatio(inkOn(fill), fill)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

it("has no ink for something that is not an opaque hex colour", () => {
  expect(inkOn("rgba(0,0,0,.2)")).toBe("inherit");
  expect(inkOn("")).toBe("inherit");
  expect(isHexColor("#12345")).toBe(false);
  expect(isHexColor(undefined)).toBe(false);
});

it("tints the paper of the given theme", () => {
  expect(washOn("#ff0000", "light")).toBe("#ffe0e0");
  const dark = washOn("#ff0000", "dark");
  expect(contrastRatio(dark, surface.dark.paper)).toBeLessThan(2);
  expect(dark).not.toBe(surface.dark.paper);
  expect(washOn("nope", "light")).toBe(surface.light.paper);
});
