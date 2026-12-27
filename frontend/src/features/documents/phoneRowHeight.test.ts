import { phoneRowHeight } from "./phoneRowHeight";
import { makeRow } from "./testRows";

const oneLine = () => 100;
const twoLines = () => 500;

it("makes room for tags and a second line of the title", () => {
  const plain = makeRow(1);
  const tagged = makeRow(2, { tags: [1] });
  const base = phoneRowHeight(plain, 390, oneLine);
  expect(phoneRowHeight(tagged, 390, oneLine)).toBeGreaterThan(base);
  expect(phoneRowHeight(tagged, 390, twoLines) - phoneRowHeight(tagged, 390, oneLine)).toBe(20);
});

it("goes by the width there is", () => {
  const row = makeRow(1, { tags: [1] });
  const measure = () => 280;
  expect(phoneRowHeight(row, 360, measure)).toBeGreaterThan(phoneRowHeight(row, 420, measure));
});
