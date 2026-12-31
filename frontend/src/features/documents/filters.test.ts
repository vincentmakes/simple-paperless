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
  requestParams,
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
  // Never together with a range.
  added_days: null,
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
    ["added_days=7", { added_days: 7 }],
    ["added_days=14", {}],
    ["added_days=0", {}],
    ["added_days=abc", {}],
    ["added_days=30&added_from=2026-01-01&added_to=2026-02-01", { added_days: 30 }],
    ["added_days=14&added_from=2026-01-01", { added_from: "2026-01-01" }],
    ["query=%20%20&page=7&evil=1", {}],
    ["query=%20bill%20", { query: "bill" }],
  ])("leaves out what makes no sense: %s", (search, expected) => {
    expect(parse(search)).toEqual({ ...NO_FILTERS, ...expected });
  });

  it("cuts a search text to what the gateway takes", () => {
    expect(parse(`query=${"x".repeat(900)}`).query).toHaveLength(500);
  });

  it.each([1, 7, 30] as const)("brings a period of %s back", (added_days) => {
    const filters = { ...NO_FILTERS, tags_any: [2], added_days };
    expect(filterParams(filters)).toBe(`tags_any=2&added_days=${added_days}`);
    expect(parse(filterParams(filters))).toEqual(filters);
  });
});

describe("what the gateway is asked", () => {
  const today = new Date(2026, 0, 3, 12);

  it("has the first day of the period, and not the period", () => {
    const params = filterParams({ ...EVERYTHING, added_from: null, added_to: null, added_days: 7 });
    const asked = parse(requestParams(params, today));
    expect(requestParams(params, today)).not.toContain("added_days");
    expect(asked).toEqual({ ...EVERYTHING, added_from: "2025-12-27", added_to: null });
    expect(requestParams("added_days=1", today)).toBe("added_from=2026-01-02");
  });

  it.each(["", filterParams(EVERYTHING), filterParams({ ...NO_FILTERS, query: "&added_days=7" })])(
    "is the address itself without a period: %s",
    (params) => {
      expect(requestParams(params, today)).toBe(params);
    },
  );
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

it("counts a period as one filter, and clears it", () => {
  const filters: DocumentFilters = { ...NO_FILTERS, query: "x", inbox: true, added_days: 30 };
  expect(countFilters(filters)).toBe(2);
  expect(countFilters(filters, "recent")).toBe(1);
  expect(countFilters(filters, "added")).toBe(0);
  expect(clearSection(filters, "recent")).toEqual({ ...filters, added_days: null });
  expect(clearFilters(filters)).toEqual({ ...NO_FILTERS, query: "x" });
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

  describe("with a period", () => {
    beforeEach(() => {
      vi.useFakeTimers({ now: new Date(2026, 4, 12, 9) });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      ["inside", new Date(2026, 4, 10, 8).toISOString(), true],
      ["at the start of its first day", new Date(2026, 4, 5).toISOString(), true],
      ["just before it", new Date(2026, 4, 4, 23, 59).toISOString(), false],
      ["at a time nobody can read", "soon", true],
    ])("takes a document added %s: %s → %s", (_, added, expected) => {
      expect(matchesFilters(makeRow(1, { added }), { ...NO_FILTERS, added_days: 7 }, [])).toBe(expected);
    });
  });

  it("knows the inbox by its tags", () => {
    expect(matchesFilters(row, { ...NO_FILTERS, inbox: true }, [2])).toBe(true);
  });
});

describe("saved views", () => {
  it("brings every filter back", () => {
    expect(fromViewFilters(toViewFilters(EVERYTHING))).toEqual(EVERYTHING);
    const { added_days: _, ...storable } = NO_FILTERS;
    expect(Object.keys(toViewFilters(EVERYTHING)).sort()).toEqual(Object.keys(storable).sort());
  });

  it("has no place for a period", () => {
    expect(toViewFilters({ ...NO_FILTERS, tags_any: [2], added_days: 7 })).toEqual({ tags_any: [2] });
  });

  it("tells one period from another, and from none", () => {
    const week = { ...NO_FILTERS, added_days: 7 as const };
    expect(sameFilters(week, { ...week })).toBe(true);
    expect(sameFilters(week, { ...week, added_days: 30 })).toBe(false);
    expect(sameFilters(week, NO_FILTERS)).toBe(false);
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
