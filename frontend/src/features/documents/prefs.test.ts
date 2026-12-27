import { COLUMN_IDS, completeOrder, DEFAULT_PREFS, validatePrefs } from "./prefs";

it("accepts what it wrote itself", () => {
  const prefs = {
    ...DEFAULT_PREFS,
    groupBy: "year",
    collapsed: { year: ["2024"] },
    columnWidths: { title: 300 },
    sort: { column: "title", direction: "asc" },
    sidebarOpen: false,
  };
  expect(validatePrefs(JSON.parse(JSON.stringify(prefs)))).toEqual(prefs);
});

it("drops everything it does not know", () => {
  expect(
    validatePrefs({
      groupBy: "owner",
      collapsed: { year: ["2024", 5], owner: ["x"], tags: "all" },
      columnOrder: "title",
      hiddenColumns: ["title", "added", "added", "nope"],
      columnWidths: { title: 9, created: "wide", added: 120, nope: 100 },
      sort: { column: "nope", direction: "asc" },
      sidebarOpen: "yes",
      openSections: ["tags", "nope"],
    }),
  ).toEqual({
    groupBy: null,
    collapsed: { year: ["2024"] },
    columnOrder: undefined,
    hiddenColumns: ["added"],
    columnWidths: { added: 120 },
    sort: null,
    sidebarOpen: null,
    openSections: ["tags"],
  });
});

it("puts columns a stored order lacks beside their neighbour", () => {
  const order = completeOrder(["created", "title"]);
  expect([...order].sort()).toEqual([...COLUMN_IDS].sort());
  expect(order.indexOf("correspondent")).toBe(order.indexOf("title") + 1);
  expect(order.indexOf("added")).toBe(order.indexOf("created") + 1);
});
