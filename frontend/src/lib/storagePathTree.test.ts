import { makeStoragePath } from "@/test/fixtures";
import {
  buildStoragePathTree,
  isInside,
  joinName,
  renamedInside,
  searchTree,
  splitFolder,
  splitName,
  summarizeSelection,
  type StoragePathNode,
} from "./storagePathTree";
import { flattenTree } from "./tree";

const path = (id: number, name: string, document_count = 1) => makeStoragePath(id, name, { document_count });
/** "Finance (3): 1 2" with what is inside it below, moved in. */
const outline = (nodes: StoragePathNode[], indent = ""): string[] =>
  nodes.flatMap((n) => [
    `${indent}${n.label} (${n.documentCount}): ${n.ids.join(" ")}`,
    ...outline(n.children, `${indent}  `),
  ]);

it.each([
  ["Finance/Taxes", ["Finance", "Taxes"]],
  [" Finance / Taxes ", ["Finance", "Taxes"]],
  ["/Finance//Taxes/", ["Finance", "Taxes"]],
  ["Car", ["Car"]],
  ["/", ["/"]],
])("splits %j", (name, parts) => {
  expect(splitName(name)).toEqual(parts);
});

it.each([
  ["Finance/Taxes/2025", { folder: "Finance/Taxes", label: "2025" }],
  ["Car", { folder: "", label: "Car" }],
  ["/", { folder: "", label: "/" }],
])("takes the folder off %j", (name, parts) => {
  expect(splitFolder(name)).toEqual(parts);
});

it.each([
  ["Finance", "Taxes", "Finance/Taxes"],
  ["", "Car", "Car"],
  [" Finance / Bank/", " Cards ", "Finance/Bank/Cards"],
  ["", "Finance/Taxes", "Finance/Taxes"],
  ["", " / ", ""],
])("puts together %j and %j", (folder, label, name) => {
  expect(joinName(folder, label)).toBe(name);
});

describe("a folder that gets another name", () => {
  const items = [
    path(1, "Finance/Bank"),
    path(2, "Finance / Bank / Cards"),
    path(3, "finance/Bank/Old/2020"),
    path(4, "Home"),
  ];
  const [finance, home] = buildStoragePathTree(items, "en");
  const bank = finance.children[0];
  const names = (node: StoragePathNode, name: string) =>
    renamedInside(node, name).map((r) => [r.item.id, r.name]);

  it("renames what is inside it, not itself", () => {
    expect(names(bank, "Finance/Banks")).toEqual([[2, "Finance/Banks/Cards"], [3, "Finance/Banks/Old/2020"]]);
    expect(names(home, "House")).toEqual([]);
  });

  it("moves it into another folder, and to the top", () => {
    expect(names(finance, "Home/Money")).toEqual([
      [1, "Home/Money/Bank"],
      [2, "Home/Money/Bank/Cards"],
      [3, "Home/Money/Bank/Old/2020"],
    ]);
    expect(names(bank, "Bank")).toEqual([[2, "Bank/Cards"], [3, "Bank/Old/2020"]]);
  });

  it("begins with the ones further out, so that a name is free before it is given again", () => {
    const [a] = buildStoragePathTree([path(1, "A/A/A/x"), path(2, "A/A/x")]);
    expect(names(a.children[0], "A")).toEqual([[2, "A/x"], [1, "A/A/x"]]);
  });

  it("knows what would be inside it", () => {
    expect(isInside(finance, "finance / Old")).toBe(true);
    expect(isInside(finance, "Finance")).toBe(false);
    expect(isInside(finance, "Finances/Old")).toBe(false);
  });
});

it("makes folders of the names, sorted, with what is below them", () => {
  const tree = buildStoragePathTree(
    [path(10, "Work/Travel/Receipts", 2), path(9, "Work/Invoices", 4), path(7, "Éclair"), path(1, "Finance 10"), path(2, "Finance 9")],
    "en",
  );
  expect(outline(tree)).toEqual([
    "Éclair (1): 7",
    "Finance 9 (1): 2",
    "Finance 10 (1): 1",
    "Work (6): 9 10",
    "  Invoices (4): 9",
    "  Travel (2): 10",
    "    Receipts (2): 10",
  ]);
  expect(tree[3]).toMatchObject({ fullName: "Work", own: [] });
  expect(tree[3].children[1].children[0].fullName).toBe("Work/Travel/Receipts");
});

it("knows a storage path that is a folder too, whichever comes first", () => {
  for (const items of [
    [path(6, "Home", 5), path(4, "Home/Utilities", 3)],
    [path(4, "Home/Utilities", 3), path(6, "Home", 5)],
  ]) {
    const [home] = buildStoragePathTree(items);
    expect(home.own.map(({ id }) => id)).toEqual([6]);
    expect(home).toMatchObject({ ids: [6, 4], documentCount: 8 });
  }
});

it("merges folders that differ in case only, and names them as first seen", () => {
  const tree = buildStoragePathTree([path(1, "Finance/Bank"), path(2, "finance/Taxes"), path(3, "FINANCE/bank")]);
  expect(outline(tree)).toEqual(["Finance (3): 1 3 2", "  Bank (2): 1 3", "  Taxes (1): 2"]);
});

it("gives each folder a key that no id can have", () => {
  const nodes = flattenTree(buildStoragePathTree([path(1, "2024/Q1"), path(2, "2024")]));
  expect(nodes.map(({ key, parent }) => [key, parent])).toEqual([
    ["/2024", undefined],
    ["/2024/q1", "/2024"],
  ]);
});

it("finds a part of the tree, in which a folder stands for what is left of it", () => {
  const tree = buildStoragePathTree([
    path(1, "Finance/Taxes", 5),
    path(2, "Finance/Bank", 3),
    path(6, "Home", 4),
    path(4, "Home/Taxes/Old", 2),
    path(5, "Home/Taxes", 1),
    path(7, "Café"),
  ], "en");
  // Home is a storage path too, but not one that was looked for.
  expect(outline(searchTree(tree, "TAX"))).toEqual([
    "Finance (5): 1",
    "  Taxes (5): 1",
    "Home (3): 5 4",
    "  Taxes (3): 5 4",
    "    Old (2): 4",
  ]);
  expect(searchTree(tree, "tax")[1].own).toEqual([]);
  // A folder that matches itself is there with everything in it.
  expect(searchTree(tree, "fin")).toEqual([tree[1]]);
  expect(outline(searchTree(tree, "home/tax"))[0]).toBe("Home (3): 5 4");
  expect(outline(searchTree(tree, "cafe\u0301"))).toEqual(["Café (1): 7"]);
  expect(searchTree(tree, "garden")).toEqual([]);
  // The tree itself is as before.
  expect(tree[1]).toMatchObject({ ids: [2, 1], documentCount: 8 });
});

it("sums a selection up by whole folders", () => {
  const tree = buildStoragePathTree([
    path(1, "Finance/Bank"),
    path(2, "Finance/Taxes"),
    path(6, "Home"),
    path(4, "Home/Utilities"),
    path(7, "Car"),
  ]);
  const summary = (...ids: number[]) =>
    summarizeSelection(tree, new Set(ids)).map((c) => (c.kind === "folder" ? c.node.fullName : c.id));
  expect(summary(1, 2)).toEqual(["Finance"]);
  expect(summary(1)).toEqual([1]);
  expect(summary(6)).toEqual([6]);
  expect(summary(1, 2, 4, 6, 7)).toEqual([7, "Finance", "Home"]);
  expect(summary()).toEqual([]);
});
