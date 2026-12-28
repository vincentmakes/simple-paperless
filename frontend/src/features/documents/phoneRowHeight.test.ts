import { phoneRowHeight, phoneRowIndent } from "./phoneRowHeight";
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

it("moves a document in a folder in, which leaves less for its title", () => {
  const inFolder = (__level: number) => ({ ...makeRow(1), __level });
  expect([0, 1, 4, 6].map((level) => phoneRowIndent(inFolder(level)))).toEqual([12, 24, 60, 60]);
  expect(phoneRowIndent(makeRow(1))).toBe(0);
  // 390 - 2 * 16 - 46 - 14 = 298 for the title, of which it leaves 2.
  const measure = () => 290;
  const tags = { tags: [1] };
  const flat = phoneRowHeight({ ...makeRow(1), ...tags }, 390, measure);
  expect(phoneRowHeight({ ...inFolder(0), ...tags }, 390, measure)).toBe(flat + 20);
});
