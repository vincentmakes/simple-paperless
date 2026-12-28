import { COLUMN_IDS, completeOrder, DEFAULT_PREFS, validatePrefs } from "./prefs";

it("accepts what it wrote itself", () => {
  const prefs = {
    ...DEFAULT_PREFS,
    groupBy: "year",
    collapsed: { year: ["2024"] },
    columnWidths: { title: 300 },
    sort: { column: "title", direction: "asc" },
    sidebarOpen: false,
    sidebarTab: "views",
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
      sidebarTab: "tags",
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
    sidebarTab: undefined,
    openSections: ["tags"],
  });
});

it("puts columns a stored order lacks beside their neighbour", () => {
  const order = completeOrder(["created", "title"]);
  expect([...order].sort()).toEqual([...COLUMN_IDS].sort());
  expect(order.indexOf("correspondent")).toBe(order.indexOf("title") + 1);
  expect(order.indexOf("added")).toBe(order.indexOf("created") + 1);
});

it("remembers whether storage paths are folders, as a yes or no only", () => {
  expect(DEFAULT_PREFS.nestStoragePaths).toBe(false);
  expect(validatePrefs({ nestStoragePaths: true }).nestStoragePaths).toBe(true);
  expect(validatePrefs({ nestStoragePaths: "yes" }).nestStoragePaths).toBeUndefined();
});

it("keeps a column hidden that came with an update, but not one that was shown", () => {
  const before = COLUMN_IDS.filter((id) => id !== "storage_path");
  expect(validatePrefs({ columnOrder: before, hiddenColumns: ["added"] }).hiddenColumns).toEqual([
    "added",
    "storage_path",
  ]);
  expect(validatePrefs({ columnOrder: COLUMN_IDS, hiddenColumns: ["added"] }).hiddenColumns).toEqual(["added"]);
});
