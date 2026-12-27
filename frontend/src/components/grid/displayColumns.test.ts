import type { ColDef } from "ag-grid-community";
import { displayColumns, displayComparator } from "./displayColumns";

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const names: Record<number, string> = { 1: "Zebra", 2: "apple", 3: "item 10", 4: "item 9" };

/** Sort the way the grid does: it reverses the result for a descending sort. */
function sorted(values: unknown[], format: (p: { value: unknown }) => string, descending = false) {
  const compare = displayComparator(format, collator);
  return [...values].sort(
    (a, b) => compare(a, b, undefined, undefined, descending) * (descending ? -1 : 1),
  );
}
const byName = ({ value }: { value: unknown }) => names[value as number] ?? "";

it("sorts ids by the names shown for them", () => {
  expect(sorted([1, 2, 3, 4], byName)).toEqual([2, 4, 3, 1]);
  expect(sorted([1, 2, 3, 4], byName, true)).toEqual([1, 3, 4, 2]);
});

it("puts blanks last in both directions", () => {
  const values = [null, "b", [], "a", ""];
  const text = ({ value }: { value: unknown }) => String(value);
  expect(sorted(values, text).slice(0, 2)).toEqual(["a", "b"]);
  expect(sorted(values, text, true).slice(0, 2)).toEqual(["b", "a"]);
});

it("sorts dates by time and numbers by size", () => {
  const text: Record<string, string> = { "2026-02-01": "1 Feb", "2025-12-01": "2 Dec" };
  const date = ({ value }: { value: unknown }) => text[String(value)];
  expect(sorted(["2026-02-01", "2025-12-01"], date)).toEqual(["2025-12-01", "2026-02-01"]);
  expect(sorted([10, 9, 100], ({ value }) => String(value))).toEqual([9, 10, 100]);
});

it("formats a value once per sort, however often it is compared", () => {
  const format = vi.fn(({ value }: { value: unknown }) => String(value));
  const values = Array.from({ length: 200 }, (_, i) => (i * 37) % 200);
  expect(sorted(values, format)[199]).toBe(199);
  expect(format).toHaveBeenCalledTimes(200);
});

it("points formatted columns at their text and leaves the others alone", () => {
  const own = () => 0;
  const columns: ColDef[] = [
    { field: "a" },
    { field: "b", valueFormatter: byName },
    { field: "c", valueFormatter: byName, comparator: own },
  ];
  const [plain, formatted, custom] = displayColumns(columns, "en");
  expect(plain).toBe(columns[0]);
  expect(formatted.comparator).toBeTypeOf("function");
  expect(custom.comparator).toBe(own);
});
