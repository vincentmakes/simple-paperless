/**
 * One rule for every grid: a column's `valueFormatter` is the text it shows,
 * and sorting follows that text. AG Grid by itself sorts the raw value, so a
 * column holding ids would sort by id. Only dates sort raw: their text, "2 Jan",
 * is in no useful order. Blank cells come last in both directions.
 *
 * A `cellRenderer` only dresses up the same text. A column's own `comparator`
 * wins.
 */
import type { ColDef } from "ag-grid-community";

const isBlank = (value: unknown) =>
  value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);

/** An ISO date shown as something else. A title that starts with a date is text. */
const isDate = (value: unknown, text: string): value is string =>
  typeof value === "string" && value !== text && /^\d{4}-\d{2}-\d{2}/.test(value);

type Format = (params: { value: unknown }) => string;

/** A sort asks for the same text over and over, and formatting a date is slow. */
function cached(format: Format): (value: unknown) => string {
  const primitives = new Map<unknown, string>();
  const objects = new WeakMap<object, string>();
  return (value) => {
    if (isBlank(value)) return "";
    const isObject = typeof value === "object" && value !== null;
    let text = isObject ? objects.get(value) : primitives.get(value);
    if (text === undefined) {
      text = format({ value });
      if (isObject) objects.set(value, text);
      else primitives.set(value, text);
    }
    return text;
  };
}

export function displayComparator(format: Format, collator: Intl.Collator) {
  const textOf = cached(format);
  return (a: unknown, b: unknown, _nodeA?: unknown, _nodeB?: unknown, descending = false) => {
    const [textA, textB] = [textOf(a), textOf(b)];
    if (!textA || !textB) {
      if (!textA && !textB) return 0;
      // The grid reverses the result of a descending sort.
      return (textA ? -1 : 1) * (descending ? -1 : 1);
    }
    if (isDate(a, textA) && isDate(b, textB)) return a === b ? 0 : a < b ? -1 : 1;
    return collator.compare(textA, textB);
  };
}

/** Point each column's sort at the text it shows. Formatters read `value` alone. */
export function displayColumns<T>(columns: ColDef<T>[], locale?: string): ColDef<T>[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return columns.map((column) => {
    if (typeof column.valueFormatter !== "function" || column.comparator) return column;
    return {
      ...column,
      // Without this the grid guesses a type from the first row.
      cellDataType: false,
      comparator: displayComparator(column.valueFormatter as Format, collator),
    };
  });
}
