import { buildStoragePathTree } from "@/lib/storagePathTree";
import { tagTree } from "@/lib/tagTree";
import { makeStoragePath, makeTag } from "@/test/fixtures";
import {
  DEFAULT_SORT,
  rowDocuments,
  rowKey,
  rowName,
  visibleStoragePathRows,
  visibleTagRows,
  type ReferenceRow,
} from "./referenceRows";

/** "+" where the line of a level goes on below the row, "-" where it does not. */
const outline = (rows: ReferenceRow[]) =>
  rows.map(({ label, lines }) => `${lines.map((goesOn) => (goesOn ? "+" : "-")).join("")}${label}`);

describe("the lines of a tree", () => {
  const { roots } = tagTree([
    makeTag(1, "A"),
    makeTag(2, "First", { parent: 1 }),
    makeTag(3, "Deep", { parent: 2 }),
    makeTag(4, "Last", { parent: 1 }),
    makeTag(5, "Under last", { parent: 4 }),
    makeTag(6, "Middle", { parent: 1 }),
    makeTag(7, "Z"),
  ]);

  it("go on for as long as there are siblings", () => {
    const rows = visibleTagRows(roots, "", DEFAULT_SORT);
    expect(outline(rows)).toEqual(["A", "+First", "+-Deep", "+Last", "+-Under last", "-Middle", "Z"]);
    expect(rows.map(({ level }) => level)).toEqual([0, 1, 2, 1, 2, 1, 0]);
    expect(rows.map(({ parent }) => parent)).toEqual([undefined, "A", "First", "A", "Last", "A", undefined]);
  });

  it("follow the order that is shown", () => {
    expect(outline(visibleTagRows(roots, "", { key: "name", direction: "desc" }))).toEqual([
      "Z", "A", "+Middle", "+Last", "+-Under last", "-First", "--Deep",
    ]);
  });

  it("end where the search has taken the siblings away", () => {
    expect(outline(visibleTagRows(roots, "deep", DEFAULT_SORT))).toEqual(["A", "-First", "--Deep"]);
  });
});

describe("storage paths", () => {
  const roots = buildStoragePathTree([
    makeStoragePath(1, "Finance/Bank", { document_count: 7 }),
    makeStoragePath(2, "Finance/Taxes/2025", { document_count: 9 }),
    makeStoragePath(6, "Home", { document_count: 10 }),
    makeStoragePath(4, "Home/Büro", { document_count: 2 }),
  ]);
  const rows = (search = "", sort = DEFAULT_SORT) => visibleStoragePathRows(roots, search, sort);

  it("stand in their folders, which have a row of their own", () => {
    expect(rows().map((row) => `${row.kind} ${rowName(row)}`)).toEqual([
      "folder Finance",
      "item Finance/Bank",
      "folder Finance/Taxes",
      "item Finance/Taxes/2025",
      "item Home",
      "item Home/Büro",
    ]);
    expect(outline(rows())).toEqual(["Finance", "+Bank", "-Taxes", "--2025", "Home", "-Büro"]);
    expect(rows().map(rowKey)).toEqual(["/finance", 1, "/finance/taxes", 2, 6, 4]);
  });

  it("count for a folder all that is in it, for a storage path its own documents", () => {
    const [finance, , , , home] = rows();
    expect(rowDocuments(finance)).toEqual({ count: 16, ids: [1, 2] });
    expect(rowDocuments(home)).toEqual({ count: 10, ids: [6] });
  });

  it("are sorted among siblings by what their rows show", () => {
    expect(outline(rows("", { key: "documents", direction: "desc" }))).toEqual([
      "Finance", "+Taxes", "+-2025", "-Bank", "Home", "-Büro",
    ]);
  });

  it("are found by a part of the name, or with a slash by the full name", () => {
    expect(outline(rows("2025"))).toEqual(["Finance", "-Taxes", "--2025"]);
    expect(outline(rows("BURO"))).toEqual(["Home", "-Büro"]);
    expect(outline(rows("finance"))).toEqual(["Finance"]);
    expect(outline(rows("ce/ta"))).toEqual(["Finance", "-Taxes", "--2025"]);
    expect(rows("bank/taxes")).toEqual([]);
  });

  it("have a row each when their names differ in case only", () => {
    const twins = buildStoragePathTree([
      makeStoragePath(1, "Car"),
      makeStoragePath(2, "car"),
      makeStoragePath(3, "Car/Service"),
    ]);
    const shown = visibleStoragePathRows(twins, "", DEFAULT_SORT);
    expect(shown.map(rowKey)).toEqual([1, 3, 2]);
  });
});
