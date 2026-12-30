import {
  activeTagMode,
  clearFilters,
  clearSection,
  countFilters,
  filterParams,
  filtersOnInbox,
  fromViewFilters,
  matchesFilters,
  NO_FILTERS,
  parseFilters,
  parseViewId,
  sameFilters,
  switchTagMode,
  toViewFilters,
  type DocumentFilters,
} from "./filters";
import { makeRow } from "./testRows";

const parse = (search: string) => parseFilters(new URLSearchParams(search));
const EVERYTHING: DocumentFilters = {
  query: "water & gas, 50%",
  tags_all: [1, 2],
  tags_any: [3],
  tags_none: [4],
  untagged: true,
  correspondents: [5],
  document_types: [6, 7],
  storage_paths: [8, 9],
  no_correspondent: true,
  no_document_type: true,
  no_storage_path: true,
  created_from: "2025-01-01",
  created_to: "2025-12-31",
  added_from: "2026-01-01",
  added_to: "2026-02-28",
  inbox: true,
};

describe("the address", () => {
  it("brings every filter back", () => {
    expect(parse(filterParams(EVERYTHING))).toEqual(EVERYTHING);
  });

  it("holds nothing for filters that are not set", () => {
    expect(filterParams(NO_FILTERS)).toBe("");
    expect(parse("")).toEqual(NO_FILTERS);
  });

  it("uses the gateway's names and readable lists", () => {
    expect(filterParams({ ...NO_FILTERS, tags_any: [2, 12], inbox: true })).toBe(
      "tags_any=2,12&inbox=true",
    );
  });

  it.each([
    ["tags_any=2,abc,-3,0,2,,1e3,99999999999", { tags_any: [2] }],
    ["correspondents=4%2C%205", { correspondents: [4, 5] }],
    ["storage_paths=1%2C4,x&no_storage_path=true", { storage_paths: [1, 4], no_storage_path: true }],
    ["untagged=yes&inbox=1&no_correspondent=false", { inbox: true }],
    ["created_from=2025-02-30&created_to=yesterday&added_to=0001-01-01", {}],
    ["query=%20%20&page=7&evil=1", {}],
    ["query=%20bill%20", { query: "bill" }],
  ])("leaves out what makes no sense: %s", (search, expected) => {
    expect(parse(search)).toEqual({ ...NO_FILTERS, ...expected });
  });

  it("cuts a search text to what the gateway takes", () => {
    expect(parse(`query=${"x".repeat(900)}`).query).toHaveLength(500);
  });
});

it("counts and clears by section, leaving the search alone", () => {
  expect(countFilters(EVERYTHING)).toBe(16);
  expect(countFilters(EVERYTHING, "created")).toBe(1);
  expect(countFilters(EVERYTHING, "tags")).toBe(5);
  expect(countFilters({ ...NO_FILTERS, query: "x" })).toBe(0);
  expect(clearSection(EVERYTHING, "created")).toEqual({
    ...EVERYTHING,
    created_from: null,
    created_to: null,
  });
  expect(clearFilters(EVERYTHING)).toEqual({ ...NO_FILTERS, query: EVERYTHING.query });
});

it("moves the tags along when the match mode changes", () => {
  const any = { ...NO_FILTERS, tags_any: [1, 2], tags_none: [2] };
  expect(switchTagMode(any, "tags_any", "tags_none")).toMatchObject({
    tags_any: [],
    tags_none: [2, 1],
  });
  expect(activeTagMode(NO_FILTERS, "tags_all")).toBe("tags_all");
  expect(activeTagMode({ ...NO_FILTERS, tags_none: [1] }, "tags_any")).toBe("tags_none");
});

describe("matchesFilters", () => {
  const row = makeRow(1, { tags: [1, 2], correspondent: 5, document_type: null, storage_path: 8, created: "2025-06-15" });
  it.each<[Partial<DocumentFilters>, boolean]>([
    [{}, true],
    [{ tags_all: [1, 2] }, true],
    [{ tags_all: [1, 3] }, false],
    [{ tags_any: [3, 2] }, true],
    [{ tags_any: [3] }, false],
    [{ tags_none: [2] }, false],
    [{ untagged: true }, false],
    [{ inbox: true }, false],
    [{ correspondents: [5] }, true],
    [{ correspondents: [6] }, false],
    [{ no_correspondent: true }, false],
    [{ document_types: [1] }, false],
    [{ no_document_type: true }, true],
    [{ storage_paths: [7, 8] }, true],
    [{ storage_paths: [7] }, false],
    [{ no_storage_path: true }, false],
    [{ created_from: "2025-06-15", created_to: "2025-06-15" }, true],
    [{ created_from: "2025-06-16" }, false],
    [{ created_to: "2025-06-14" }, false],
    [{ added_from: "2100-01-01" }, false],
  ])("%o → %s", (filters, expected) => {
    expect(matchesFilters(row, { ...NO_FILTERS, ...filters }, [9])).toBe(expected);
  });

  it("knows the inbox by its tags", () => {
    expect(matchesFilters(row, { ...NO_FILTERS, inbox: true }, [2])).toBe(true);
  });
});

describe("saved views", () => {
  it("brings every filter back", () => {
    expect(fromViewFilters(toViewFilters(EVERYTHING))).toEqual(EVERYTHING);
    expect(Object.keys(toViewFilters(EVERYTHING)).sort()).toEqual(Object.keys(NO_FILTERS).sort());
  });

  it("holds only what is set", () => {
    expect(toViewFilters(NO_FILTERS)).toEqual({});
    expect(toViewFilters({ ...NO_FILTERS, query: " tax ", tags_any: [2], inbox: true })).toEqual({
      query: "tax",
      tags_any: [2],
      inbox: true,
    });
    expect(fromViewFilters({})).toEqual(NO_FILTERS);
    expect(fromViewFilters({ storage_paths: [1, 2] })).toEqual({ ...NO_FILTERS, storage_paths: [1, 2] });
  });

  it("compares filters whatever the order of their ids", () => {
    const filters = { ...NO_FILTERS, tags_any: [3, 20, 1] };
    expect(sameFilters(filters, { ...NO_FILTERS, tags_any: [20, 1, 3] })).toBe(true);
    expect(sameFilters(filters, { ...NO_FILTERS, tags_any: [20, 1] })).toBe(false);
    expect(sameFilters(filters, { ...NO_FILTERS, tags_all: [1, 3, 20] })).toBe(false);
    expect(filters.tags_any).toEqual([3, 20, 1]);
  });

  it.each([
    ["view=3", 3],
    ["tags_any=2&view=12", 12],
    ["view=3,4", null],
    ["view=abc", null],
    ["view=-1", null],
    ["", null],
  ])("reads the view from the address: %s", (search, expected) => {
    expect(parseViewId(new URLSearchParams(search))).toBe(expected);
  });
});

describe("whether the list is of documents in the inbox", () => {
  const INBOX = [1, 8];
  it.each([
    ["the switch", "inbox=true", true],
    ["an inbox tag among those of which a document has any", "tags_any=3,8", true],
    ["an inbox tag among those a document has all of", "tags_all=1,3", true],
    ["other tags", "tags_any=3&tags_all=4", false],
    ["an inbox tag that a document must not have", "tags_none=1", false],
    ["nothing", "", false],
  ])("%s", (_, search, expected) => {
    expect(filtersOnInbox(parse(search), INBOX)).toBe(expected);
  });

  it("is not without inbox tags to go by", () => {
    expect(filtersOnInbox(parse("inbox=true&tags_any=1"), [])).toBe(false);
  });
});
