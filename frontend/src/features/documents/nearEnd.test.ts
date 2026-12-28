import { isNearEnd, LOAD_AHEAD_ROWS } from "./nearEnd";

it("is near the end from a hundred rows before the last one", () => {
  const last = 499;
  expect(isNearEnd(last - LOAD_AHEAD_ROWS - 1, 500)).toBe(false);
  expect(isNearEnd(last - LOAD_AHEAD_ROWS, 500)).toBe(true);
  expect(isNearEnd(last, 500)).toBe(true);
});

it("is near the end of a list that fits on the screen, but not of one that is not drawn yet", () => {
  expect(isNearEnd(2, 3)).toBe(true);
  expect(isNearEnd(-1, 3)).toBe(false);
  expect(isNearEnd(-1, 0)).toBe(false);
});
