import type { DocumentOrdering } from "@/types";
import { COLUMN_IDS } from "../prefs";
import { makeRow } from "../testRows";
import { canServerSort, fromOrdering, movesRow, orderOfView, sameSort, toOrdering } from "./viewOrder";

const NEWEST = { column: "created", direction: "desc" } as const;

it("brings every order back that can be saved", () => {
  const savable = COLUMN_IDS.filter((column) => toOrdering({ column, direction: "asc" }));
  expect(savable).toHaveLength(8);
  expect(COLUMN_IDS.filter(canServerSort)).toEqual(savable);
  for (const column of savable) {
    for (const direction of ["asc", "desc"] as const) {
      const sort = { column, direction };
      expect(fromOrdering(toOrdering(sort), false)).toEqual(sort);
    }
  }
  expect(toOrdering({ column: "correspondent", direction: "desc" })).toBe("-correspondent__name");
});

it("has no word for the others, nor for relevance", () => {
  for (const column of ["tags", "storage_path", "original_file_name"] as const) {
    expect(toOrdering({ column, direction: "asc" })).toBeNull();
  }
  expect(toOrdering(null)).toBeNull();
});

it("knows which edits give a row another place", () => {
  const row = makeRow(1);
  const typed = makeRow(1, { document_type: 6 });
  expect(movesRow(row, typed, "-document_type__name")).toBe(true);
  expect(movesRow(row, typed, "title")).toBe(false);
  // Without an ordering the gateway sorts by the date of the document.
  expect(movesRow(row, typed, null)).toBe(false);
  expect(movesRow(row, makeRow(1, { created: "2020-01-01" }), null)).toBe(true);
});

it("reads an order it does not know as the one a list starts with", () => {
  expect(fromOrdering(null, false)).toEqual(NEWEST);
  expect(fromOrdering(null, true)).toBeNull();
  expect(fromOrdering("-owner" as DocumentOrdering, false)).toEqual(NEWEST);
});

it("starts a search the view does not have by relevance", () => {
  const view = { filters: {}, ordering: "title" } as const;
  expect(orderOfView(view, false)).toEqual({ column: "title", direction: "asc" });
  expect(orderOfView(view, true)).toBeNull();
  expect(orderOfView({ ...view, filters: { query: "tax" } }, true)).toMatchObject({ column: "title" });
});

it("compares orders by what they are", () => {
  expect(sameSort({ ...NEWEST }, { ...NEWEST })).toBe(true);
  expect(sameSort(NEWEST, { ...NEWEST, direction: "asc" })).toBe(false);
  expect(sameSort(NEWEST, null)).toBe(false);
  expect(sameSort(null, null)).toBe(true);
});
