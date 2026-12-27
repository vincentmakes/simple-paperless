import { fitCount } from "./fitCount";

it("shows everything that fits, without reserving room for +N", () => {
  expect(fitCount([50, 50, 50], 158, 4, 40)).toBe(3);
  expect(fitCount([], 100, 4, 40)).toBe(0);
});

it("reserves room for +N when something is left out", () => {
  expect(fitCount([50, 50, 50], 157, 4, 40)).toBe(2);
  expect(fitCount([50, 50, 50], 147, 4, 40)).toBe(1);
});

it("always shows one", () => {
  expect(fitCount([200, 50], 60, 4, 40)).toBe(1);
});
