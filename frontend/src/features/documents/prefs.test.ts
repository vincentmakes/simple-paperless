import { loadPrefs } from "@/hooks/usePrefs";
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
    previewDetails: false,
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
      previewDetails: 1,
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
    previewDetails: null,
    openSections: ["tags"],
  });
});

it("opens “Recently added” by default, and keeps it open or closed", () => {
  expect(DEFAULT_PREFS.openSections).toContain("recent");
  expect(validatePrefs({ openSections: ["recent"] }).openSections).toEqual(["recent"]);
  expect(validatePrefs({ openSections: ["inbox"] }).openSections).toEqual(["inbox"]);
});

it("puts columns a stored order lacks beside their neighbour", () => {
  const order = completeOrder(["created", "title"]);
  expect([...order].sort()).toEqual([...COLUMN_IDS].sort());
  expect(order.indexOf("correspondent")).toBe(order.indexOf("title") + 1);
  expect(order.indexOf("added")).toBe(order.indexOf("created") + 1);
});

it("puts the file type in front of the title in an order from before", () => {
  expect(DEFAULT_PREFS.hiddenColumns).not.toContain("file_type");
  expect(completeOrder([])[0]).toBe("file_type");
  const before = COLUMN_IDS.filter((id) => id !== "file_type");
  expect(completeOrder(before)).toEqual(COLUMN_IDS);
  const own = completeOrder(["created", "tags", "title", ...before]);
  expect(own.indexOf("file_type")).toBe(own.indexOf("title") - 1);
  expect(own[0]).toBe("created");
});

it("does not sort by the file type", () => {
  expect(validatePrefs({ sort: { column: "file_type", direction: "asc" } }).sort).toBeNull();
});

it("keeps the collapsed groups of every axis, and no name among them", () => {
  const valid = {
    tags: ["7", "/7", "__not_set__"],
    correspondent: ["4", "__not_set__"],
    document_type: ["6"],
    storage_path: ["12", "f1:12", "f10:3", "__not_visible__", "__not_set__"],
    year: ["2024"],
    month: ["2024-05"],
  };
  expect(validatePrefs({ collapsed: valid }).collapsed).toEqual(valid);
  const names = ["/medical/dr. meier", "/2024", "Bank", "/7/8", "f1:12/meier", "f1:x", "x\n12", "12 ", "0", ""];
  const stored = Object.fromEntries(
    Object.entries(valid).map(([axis, keys]) => [axis, [...names.filter((name) => axis !== "tags" || name !== "/2024"), ...keys]]),
  );
  expect(validatePrefs({ collapsed: stored }).collapsed).toEqual(valid);
});

describe("storage paths as folders", () => {
  const stored = (prefs: object) => {
    localStorage.setItem("simplepaperless.test", JSON.stringify(prefs));
    return loadPrefs("test", DEFAULT_PREFS, validatePrefs).storagePathFolders;
  };

  it("are the default, until they are switched off", () => {
    expect(DEFAULT_PREFS.storagePathFolders).toBe(true);
    expect(stored({ groupBy: "storage_path" })).toBe(true);
    expect(stored({ storagePathFolders: false })).toBe(false);
    expect(stored({ storagePathFolders: true })).toBe(true);
    expect(stored({ storagePathFolders: "no" })).toBe(true);
  });

  it("are not switched off by what version 0.2.0 stored in every browser", () => {
    const { storagePathFolders: _, ...before } = DEFAULT_PREFS;
    expect(stored({ ...before, nestStoragePaths: false })).toBe(true);
    expect(validatePrefs({ nestStoragePaths: false })).not.toHaveProperty("nestStoragePaths");
    // Nor does it have a say once the choice is made.
    expect(stored({ nestStoragePaths: true, storagePathFolders: false })).toBe(false);
  });
});

it("keeps a column hidden that came with an update, but not one that was shown", () => {
  const before = COLUMN_IDS.filter((id) => id !== "storage_path");
  expect(validatePrefs({ columnOrder: before, hiddenColumns: ["added"] }).hiddenColumns).toEqual([
    "added",
    "storage_path",
  ]);
  expect(validatePrefs({ columnOrder: COLUMN_IDS, hiddenColumns: ["added"] }).hiddenColumns).toEqual(["added"]);
});
