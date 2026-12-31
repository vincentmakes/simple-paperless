import { act, renderHook, waitFor } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import type { DocumentOrdering, DocumentRow } from "@/types";
import { makePage, makeRow } from "./testRows";
import { MAX_SINGLE_FETCHES, useDocuments } from "./useDocuments";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

/** React may drop what `useMemo` keeps. With `drops` it always does. */
const memo = vi.hoisted(() => ({ drops: false }));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  const useMemo: typeof react.useMemo = (make, deps) => {
    const kept = react.useMemo(make, deps);
    return memo.drops ? make() : kept;
  };
  return { ...react, useMemo };
});

const get = vi.mocked(api.get);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => makeRow(from + i));

interface Call {
  path: string;
  signal?: AbortSignal;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}
let calls: Call[];

beforeEach(() => {
  memo.drops = false;
  calls = [];
  get.mockReset().mockImplementation(
    (path, options) =>
      new Promise((resolve, reject) => {
        calls.push({ path, signal: options?.signal, resolve: resolve as Call["resolve"], reject });
      }),
  );
});

const answer = (i: number, value: unknown) => act(async () => calls[i].resolve(value));
const fail = (i: number, error: Error) => act(async () => calls[i].reject(error));

interface Props {
  params?: string;
  ordering?: DocumentOrdering | null;
  whole?: boolean;
  hold?: boolean;
}

function setup(
  max = 10_000,
  belongs: (row: DocumentRow) => boolean | null = () => true,
  initialProps: Props = {},
) {
  return renderHook(
    ({ params = "query=a", ordering = null, whole = false, hold }: Props) =>
      useDocuments(params, { max, ordering, whole, hold }, belongs),
    { initialProps },
  );
}
const idsOf = (rows: DocumentRow[]) => rows.map((row) => row.id);

/** Two documents loaded, nothing running. */
async function loaded(belongs?: (row: DocumentRow) => boolean | null) {
  const hook = setup(undefined, belongs);
  await answer(0, makePage(range(1, 2)));
  return hook;
}

it("shows the first page at once and appends the others", async () => {
  const { result } = setup();
  expect(result.current).toMatchObject({ phase: "loading", total: null, rows: [] });
  expect(calls[0].path).toBe("/documents?query=a&page=1&page_size=500");
  await answer(0, makePage(range(1, 2), { count: 3, has_next: true }));
  expect(result.current).toMatchObject({ phase: "appending", total: 3 });
  expect(calls[1].path).toContain("page=2");
  // Document 2 moved onto the next page meanwhile.
  await answer(1, makePage(range(2, 3), { count: 3, page: 2 }));
  expect(result.current.phase).toBe("idle");
  expect(idsOf(result.current.rows)).toEqual([1, 2, 3]);
  expect(result.current.capped).toBe(false);
});

describe("a list that is held", () => {
  it("asks for nothing, whatever happens, and looks as before the first load", async () => {
    const { result, rerender } = setup(undefined, undefined, { params: "", hold: true });
    const before = { rows: [], total: null, phase: "loading", error: null, stale: false, resultKey: null };
    act(() => {
      result.current.refresh();
      result.current.refresh({ quiet: true });
      result.current.refreshRows([1]);
      result.current.refreshRows(range(1, MAX_SINGLE_FETCHES + 1).map(({ id }) => id));
      result.current.removeRows([2]);
      result.current.loadMore();
      result.current.retry();
    });
    rerender({ params: "", ordering: "title", whole: true, hold: true });
    await act(async () => {});
    expect(calls).toEqual([]);
    expect(result.current).toMatchObject(before);
  });

  it("asks once for what it is of by then", async () => {
    const { result, rerender } = setup(undefined, undefined, { params: "", hold: true });
    rerender({ params: "query=b", ordering: "title" });
    expect(calls.map(({ path }) => path)).toEqual(["/documents?query=b&ordering=title&page=1&page_size=500"]);
    await answer(0, makePage(range(1, 2)));
    expect(result.current).toMatchObject({ phase: "idle", total: 2, resultKey: "query=b" });
    act(() => result.current.refresh());
    expect(calls).toHaveLength(2);
  });
});

describe("a period", () => {
  // Only the clock: the hook goes on by itself.
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 4, 12, 23, 50), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is asked for by its first day, seen from the day of the request", async () => {
    const { result, rerender } = setup(undefined, undefined, { params: "tags_any=2&added_days=7" });
    expect(calls[0].path).toBe("/documents?tags_any=2&added_from=2026-05-05&page=1&page_size=500");
    await answer(0, makePage(range(1, 2)));
    const { resultKey } = result.current;
    expect(result.current).toMatchObject({ phase: "idle", stale: false });

    // The next day it is still the same list, and only a refresh asks again.
    vi.setSystemTime(new Date(2026, 4, 13, 0, 10));
    rerender({ params: "tags_any=2&added_days=7" });
    expect(calls).toHaveLength(1);
    act(() => result.current.refresh());
    expect(calls[1].path).toContain("added_from=2026-05-06");
    await answer(1, makePage(range(1, 2)));
    expect(result.current).toMatchObject({ stale: false, resultKey });
    expect(calls.map(({ path }) => path).join()).not.toContain("added_days");
  });

  it("is another list than the same day as a date", async () => {
    const { result, rerender } = setup(undefined, undefined, { params: "added_days=7" });
    await answer(0, makePage(range(1, 2)));
    const { resultKey } = result.current;
    rerender({ params: "added_from=2026-05-05" });
    expect(result.current.stale).toBe(true);
    await answer(1, makePage(range(1, 2)));
    expect(result.current.resultKey).not.toBe(resultKey);
  });
});

it("stops at the cap of a list that has to be whole, and says so", async () => {
  const { result } = setup(3, undefined, { whole: true });
  await answer(0, makePage(range(1, 2), { count: 9, has_next: true }));
  await answer(1, makePage(range(3, 4), { count: 9, page: 2, has_next: true }));
  expect(result.current).toMatchObject({ phase: "idle", capped: true, long: false, hasMore: false, total: 9 });
  expect(idsOf(result.current.rows)).toEqual([1, 2, 3]);
  expect(calls).toHaveLength(2);
});

describe("a list that ends at the cap", () => {
  /** Four of five documents, grouped. Document 1 does not match any more. */
  async function capped() {
    const hook = setup(4, (row) => row.id !== 1, { whole: true });
    await answer(0, makePage(range(1, 4), { count: 5, has_next: true }));
    expect(hook.result.current).toMatchObject({ phase: "idle", capped: true });
    return hook;
  }

  it("is refreshed when a document drops out, for others move up into it", async () => {
    const { result } = await capped();
    act(() => result.current.refreshRows([1]));
    await answer(1, makeRow(1));
    expect(result.current.phase).toBe("refreshing");
    await answer(2, makePage(range(2, 5)));
    expect(result.current).toMatchObject({ phase: "idle", capped: false, total: 4 });
    expect(idsOf(result.current.rows)).toEqual([2, 3, 4, 5]);
  });

  it("is not taken for a whole one, however few documents are said to be left", async () => {
    const { result, rerender } = await capped();
    act(() => result.current.removeRows([1]));
    expect(result.current).toMatchObject({ capped: true, total: 4 });
    rerender({ whole: false });
    expect(calls).toHaveLength(2);
    expect(calls[1].path).toContain("page=1&");
  });
});

it("cancels when the filters change and keeps the old rows, marked stale", async () => {
  const { result, rerender } = setup();
  await answer(0, makePage(range(1, 2), { count: 4, has_next: true }));
  rerender({ params: "query=b" });
  expect(calls[1].signal?.aborted).toBe(true);
  expect(result.current).toMatchObject({ stale: true, phase: "loading" });
  // The late answer is for nobody.
  await answer(1, makePage(range(3, 4), { page: 2 }));
  expect(idsOf(result.current.rows)).toEqual([1, 2]);
  await answer(2, makePage([makeRow(8)]));
  expect(result.current).toMatchObject({ stale: false, total: 1 });
  expect(idsOf(result.current.rows)).toEqual([8]);
});

it("keeps what arrived before an error and goes on from there", async () => {
  const { result } = setup();
  await answer(0, makePage(range(1, 2), { count: 3, has_next: true }));
  await fail(1, new ApiError(502, "paperless_unreachable", "x"));
  expect(result.current.error).toBeInstanceOf(ApiError);
  expect(result.current.phase).toBe("idle");
  expect(idsOf(result.current.rows)).toEqual([1, 2]);
  act(() => result.current.retry());
  expect(calls[2].path).toContain("page=2");
  await answer(2, makePage([makeRow(3)], { count: 3, page: 2 }));
  expect(result.current.error).toBeNull();
  expect(idsOf(result.current.rows)).toEqual([1, 2, 3]);
});

it("refreshes without taking the rows away", async () => {
  const { result } = await loaded();
  act(() => result.current.refresh());
  expect(result.current.phase).toBe("refreshing");
  expect(result.current.rows).toHaveLength(2);
  await answer(1, makePage([makeRow(2, { title: "New" })]));
  expect(result.current.rows.map((r) => r.title)).toEqual(["New"]);
});

it("starts over after a refresh that failed", async () => {
  const { result } = await loaded();
  act(() => result.current.refresh());
  await fail(1, new ApiError(500, "paperless_error", "x"));
  expect(result.current.rows).toHaveLength(2);
  act(() => result.current.retry());
  expect(calls[2].path).toContain("page=1&");
});

describe("a quiet refresh", () => {
  const error = new ApiError(0, "network_error", "x");

  it("replaces the rows when it succeeds", async () => {
    const { result } = await loaded();
    act(() => result.current.refresh({ quiet: true }));
    expect(result.current).toMatchObject({ phase: "refreshing", quiet: true });
    await answer(1, makePage([makeRow(2)]));
    expect(result.current).toMatchObject({ phase: "idle", total: 1 });
    expect(idsOf(result.current.rows)).toEqual([2]);
  });

  it("leaves everything as it was when it fails, halfway too", async () => {
    const { result } = await loaded();
    const { rows, total, phase, stale } = result.current;
    act(() => result.current.refresh({ quiet: true }));
    await answer(1, makePage([makeRow(8)], { count: 2, has_next: true }));
    await fail(2, error);
    expect(result.current).toMatchObject({ total, phase, stale, error: null });
    expect(result.current.rows).toBe(rows);
  });

  it("keeps an error, and with it the place where it goes on", async () => {
    const { result } = setup();
    await answer(0, makePage(range(1, 2), { count: 3, has_next: true }));
    await fail(1, new ApiError(502, "paperless_unreachable", "x"));
    const { error: before } = result.current;
    act(() => result.current.refresh({ quiet: true }));
    expect(result.current.error).toBe(before);
    await fail(2, error);
    expect(result.current).toMatchObject({ phase: "idle", total: 3 });
    expect(result.current.error).toBe(before);
    act(() => result.current.retry());
    expect(calls[3].path).toContain("page=2");
    await answer(3, makePage([makeRow(3)], { count: 3, page: 2 }));
    expect(result.current.error).toBeNull();
    expect(idsOf(result.current.rows)).toEqual([1, 2, 3]);
  });

  it("ends an error when it succeeds", async () => {
    const { result } = await loaded();
    act(() => result.current.refresh());
    await fail(1, error);
    act(() => result.current.refresh({ quiet: true }));
    await answer(2, makePage(range(1, 3)));
    expect(result.current).toMatchObject({ error: null, total: 3 });
  });

  it("lets a long list go on after a failure", async () => {
    const { result } = setup(2);
    await answer(0, makePage(range(1, 2), { count: 5, has_next: true }));
    act(() => result.current.refresh({ quiet: true }));
    await fail(1, error);
    act(() => result.current.loadMore());
    expect(calls[2].path).toContain("page=2");
    await answer(2, makePage(range(3, 4), { count: 5, page: 2, has_next: true }));
    expect(idsOf(result.current.rows)).toEqual([1, 2, 3, 4]);
  });

  it("is as loud as the refresh it takes the place of", async () => {
    const { result } = await loaded();
    act(() => result.current.refresh());
    act(() => result.current.refresh({ quiet: true }));
    await fail(2, error);
    expect(result.current.error).toBe(error);
  });

  it("is an ordinary load as long as there is no list", async () => {
    const { result } = setup();
    act(() => result.current.refresh({ quiet: true }));
    expect(calls[0].signal?.aborted).toBe(true);
    expect(result.current).toMatchObject({ phase: "loading", quiet: false });
    await fail(1, error);
    expect(result.current.error).toBe(error);
  });
});

describe("changed documents", () => {
  it("fetches only them, and drops one that is gone", async () => {
    const { result } = await loaded();
    act(() => result.current.refreshRows([1, 2]));
    expect(calls.slice(1).map((c) => c.path)).toEqual(["/documents/1", "/documents/2"]);
    await answer(1, { ...makeRow(1, { title: "Edited" }), content: "long text", notes: [] });
    await fail(2, new ApiError(404, "not_found", "x"));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0].title).toBe("Edited");
    expect(result.current.rows[0]).not.toHaveProperty("content");
    expect(result.current.total).toBe(1);
  });

  it("drops one that no longer matches and adds one that does now", async () => {
    const { result } = await loaded((row) => row.id !== 1);
    act(() => result.current.refreshRows([1, 7]));
    await answer(1, makeRow(1));
    await answer(2, makeRow(7));
    expect(idsOf(result.current.rows)).toEqual([7, 2]);
  });

  it("takes deleted ones away without a request, also when an answer comes late", async () => {
    const { result } = await loaded();
    act(() => result.current.refreshRows([1]));
    act(() => result.current.removeRows([1]));
    expect(idsOf(result.current.rows)).toEqual([2]);
    expect(result.current.total).toBe(1);
    await answer(1, makeRow(1));
    expect(idsOf(result.current.rows)).toEqual([2]);
    expect(calls).toHaveLength(2);
  });

  it("asks the server when only it can tell", async () => {
    const { result } = await loaded(() => null);
    act(() => result.current.refreshRows([7]));
    await answer(1, makeRow(7));
    expect(result.current.phase).toBe("refreshing");
    expect(calls[2].path).toContain("/documents?");
  });

  it("reloads the list when they are many", async () => {
    const { result } = await loaded();
    act(() => result.current.refreshRows(range(1, MAX_SINGLE_FETCHES + 1).map((r) => r.id)));
    expect(calls).toHaveLength(2);
    expect(calls[1].path).toContain("page=1");
  });
});

describe("changes during a refresh", () => {
  const titles = (rows: DocumentRow[]) => rows.map((row) => row.title);

  /** Documents 1 to 3 loaded, and the first of two pages read again. */
  async function halfRefreshed(belongs?: (row: DocumentRow) => boolean | null) {
    const hook = setup(undefined, belongs);
    await answer(0, makePage(range(1, 3)));
    act(() => hook.result.current.refresh());
    await answer(1, makePage(range(1, 2), { count: 3, has_next: true }));
    expect(hook.result.current.phase).toBe("refreshing");
    return hook;
  }

  it("keeps an edit of a row that was read before it", async () => {
    const { result } = await halfRefreshed();
    act(() => result.current.refreshRows([1]));
    await answer(3, makeRow(1, { title: "Edited" }));
    await answer(2, makePage([makeRow(3)], { count: 3, page: 2 }));
    expect(result.current).toMatchObject({ phase: "idle", total: 3 });
    expect(titles(result.current.rows)).toEqual(["Edited", "Document 2", "Document 3"]);
  });

  it("keeps an edit of a row whose page is still on its way", async () => {
    const { result } = await halfRefreshed();
    act(() => result.current.refreshRows([3]));
    await answer(3, makeRow(3, { title: "Edited" }));
    // The server had put this page together before the edit.
    await answer(2, makePage([makeRow(3)], { count: 3, page: 2 }));
    expect(titles(result.current.rows)).toEqual(["Document 1", "Document 2", "Edited"]);
  });

  it("does not bring back what was deleted", async () => {
    const { result } = await loaded();
    act(() => result.current.refresh());
    act(() => result.current.removeRows([1]));
    await answer(1, makePage(range(1, 2)));
    expect(result.current).toMatchObject({ phase: "idle", total: 1 });
    expect(idsOf(result.current.rows)).toEqual([2]);
  });

  it("keeps a document that was added", async () => {
    const { result } = await loaded();
    act(() => result.current.refresh());
    act(() => result.current.refreshRows([7]));
    await answer(2, makeRow(7));
    await answer(1, makePage(range(1, 2)));
    expect(idsOf(result.current.rows)).toEqual([7, 1, 2]);
    expect(result.current.total).toBe(3);
  });

  it("starts over when a document drops out, for it moves the pages", async () => {
    const { result } = await halfRefreshed((row) => row.id !== 1);
    act(() => result.current.refreshRows([1]));
    await answer(3, makeRow(1));
    expect(calls[2].signal?.aborted).toBe(true);
    expect(calls[4].path).toContain("page=1&");
    await answer(4, makePage(range(2, 3)));
    expect(result.current).toMatchObject({ phase: "idle", total: 2 });
    expect(idsOf(result.current.rows)).toEqual([2, 3]);
  });

  it("forgets them with the next refresh", async () => {
    const { result } = await loaded();
    act(() => result.current.refresh());
    act(() => result.current.refreshRows([1]));
    await answer(2, makeRow(1, { title: "Edited" }));
    await answer(1, makePage(range(1, 2)));
    act(() => result.current.refresh());
    await answer(3, makePage([makeRow(1, { title: "Edited again" }), makeRow(2)]));
    expect(titles(result.current.rows)).toEqual(["Edited again", "Document 2"]);
  });

  it("treats the pages of a first load the same way", async () => {
    const { result } = setup();
    await answer(0, makePage(range(1, 2), { count: 4, has_next: true }));
    act(() => result.current.removeRows([3]));
    await answer(1, makePage(range(3, 4), { count: 4, page: 2 }));
    expect(idsOf(result.current.rows)).toEqual([1, 2, 4]);
    expect(result.current.total).toBe(3);
  });
});

describe("a list that is too long to be loaded whole", () => {
  const MAX = 4;
  /** Page `page` of nine documents, two on each. */
  const pageOf = (page: number, count = 9) =>
    makePage(range(2 * page - 1, Math.min(2 * page, count)), { count, page, has_next: 2 * page < count });

  /** The first `pages` pages loaded, nothing running. */
  async function long(pages = 1, props: Props = {}, belongs?: (row: DocumentRow) => boolean | null) {
    const hook = setup(MAX, belongs, props);
    await answer(0, pageOf(1));
    for (let page = 2; page <= pages; page += 1) {
      act(() => hook.result.current.loadMore());
      await answer(page - 1, pageOf(page));
    }
    expect(calls).toHaveLength(pages);
    return hook;
  }

  it("stops after the first page, and says that there is more", async () => {
    const { result } = await long();
    expect(result.current).toMatchObject({ phase: "idle", long: true, hasMore: true, capped: false, total: 9 });
    expect(calls).toHaveLength(1);
  });

  it("loads the next page on demand, past the limit and up to the end", async () => {
    const { result } = await long();
    act(() => result.current.loadMore());
    expect(result.current.phase).toBe("appending");
    expect(calls[1].path).toContain("page=2&");
    // Document 2 moved onto the next page meanwhile.
    await answer(1, makePage(range(2, 3), { count: 9, page: 2, has_next: true }));
    expect(idsOf(result.current.rows)).toEqual([1, 2, 3]);
    for (const page of [3, 4]) {
      act(() => result.current.loadMore());
      await answer(page - 1, pageOf(page));
    }
    expect(result.current).toMatchObject({ phase: "idle", hasMore: true });
    act(() => result.current.loadMore());
    await answer(4, pageOf(5));
    expect(idsOf(result.current.rows)).toEqual([1, 2, 3, 5, 6, 7, 8, 9]);
    expect(result.current).toMatchObject({ long: true, hasMore: false, capped: false });
    act(() => result.current.loadMore());
    expect(calls).toHaveLength(5);
  });

  it("asks for a page once, however often the grid reports the end", async () => {
    const { result } = await long();
    act(() => {
      result.current.loadMore();
      result.current.loadMore();
    });
    act(() => result.current.loadMore());
    expect(calls).toHaveLength(2);
    expect(calls[1].signal?.aborted).toBe(false);
  });

  it("does not load more during a refresh, nor in the moment one starts", async () => {
    const { result } = await long();
    act(() => {
      result.current.refresh();
      result.current.loadMore();
    });
    act(() => result.current.loadMore());
    expect(calls).toHaveLength(2);
    expect(calls[1].path).toContain("page=1&");
    expect(calls[1].signal?.aborted).toBe(false);
    await answer(1, pageOf(1));
    act(() => result.current.loadMore());
    expect(calls[2].path).toContain("page=2&");
  });

  it("does not take the end of a run that was given up for the end of the refresh after it", async () => {
    const { result } = await long();
    // All before the next render.
    await act(async () => {
      result.current.loadMore();
      result.current.refresh();
      calls[1].resolve(pageOf(2));
      await new Promise((resolve) => setTimeout(resolve));
      result.current.loadMore();
    });
    expect(calls).toHaveLength(3);
    expect(calls[2].path).toContain("page=1&");
    expect(calls[2].signal?.aborted).toBe(false);
  });

  it("keeps its place when React forgets what was memoised", async () => {
    const { result, rerender } = await long(2, { ordering: "title" });
    memo.drops = true;
    rerender({ ordering: "title" });
    expect(calls).toHaveLength(2);
    act(() => result.current.loadMore());
    rerender({ ordering: "title" });
    expect(calls).toHaveLength(3);
    expect(calls[2].path).toContain("page=3&");
    expect(calls[2].signal?.aborted).toBe(false);
  });

  it("never loads more of a list that comes by itself", async () => {
    const { result } = setup();
    await answer(0, makePage(range(1, 2), { count: 3, has_next: true }));
    act(() => result.current.loadMore());
    await answer(1, makePage([makeRow(3)], { count: 3, page: 2 }));
    act(() => result.current.loadMore());
    expect(calls).toHaveLength(2);
  });

  it("keeps the rows when a page fails, and goes on there only when told to", async () => {
    const { result } = await long(2);
    act(() => result.current.loadMore());
    await fail(2, new ApiError(502, "paperless_unreachable", "x"));
    expect(idsOf(result.current.rows)).toEqual([1, 2, 3, 4]);
    expect(result.current.error).toBeInstanceOf(ApiError);
    act(() => result.current.loadMore());
    expect(calls).toHaveLength(3);
    act(() => result.current.retry());
    expect(calls[3].path).toContain("page=3&");
    await answer(3, pageOf(3));
    expect(result.current).toMatchObject({ phase: "idle", error: null, hasMore: true });
    expect(result.current.rows).toHaveLength(6);
    expect(calls).toHaveLength(4);
  });

  it("reads the list again when the next page does not exist any more", async () => {
    const { result } = await long();
    act(() => result.current.loadMore());
    await fail(1, new ApiError(404, "not_found", "x"));
    act(() => result.current.retry());
    expect(calls[2].path).toContain("page=1&");
    await answer(2, makePage(range(1, 2)));
    expect(result.current).toMatchObject({ phase: "idle", error: null, long: false, total: 2 });
  });

  it("asks for pages no larger than the limit", async () => {
    await long(2);
    expect(calls.map(({ path }) => path)).toEqual([
      "/documents?query=a&page=1&page_size=4",
      "/documents?query=a&page=2&page_size=4",
    ]);
  });

  describe("order", () => {
    it("is the server's, unless the list has to be whole", async () => {
      setup(MAX, undefined, { params: "", ordering: "-title" });
      expect(calls[0].path).toBe("/documents?ordering=-title&page=1&page_size=4");
      setup(MAX, undefined, { ordering: "-title", whole: true });
      expect(calls[1].path).toBe("/documents?query=a&page=1&page_size=4");
    });

    it("starts at the top when it changes, with the old rows until then", async () => {
      const { result, rerender } = await long(2, { ordering: "title" });
      rerender({ ordering: "-title" });
      expect(calls[2].path).toBe("/documents?query=a&ordering=-title&page=1&page_size=4");
      expect(result.current).toMatchObject({ phase: "loading", stale: false });
      expect(result.current.rows).toHaveLength(4);
      await answer(2, makePage([makeRow(9), makeRow(8)], { count: 9, has_next: true }));
      expect(idsOf(result.current.rows)).toEqual([9, 8]);
      act(() => result.current.loadMore());
      expect(calls[3].path).toContain("ordering=-title&page=2&");
    });

    it("does not reload a list that is whole, not even while its pages come", async () => {
      const { result, rerender } = setup(MAX, undefined, { ordering: "title" });
      await answer(0, makePage(range(1, 2), { count: 3, has_next: true }));
      rerender({ ordering: "added" });
      expect(calls[1].signal?.aborted).toBe(false);
      await fail(1, new ApiError(502, "paperless_unreachable", "x"));
      act(() => result.current.retry());
      // The pages of another order would not fit the ones that are there.
      expect(calls[2].path).toContain("ordering=title&page=2&");
      await answer(2, makePage([makeRow(3)], { count: 3, page: 2 }));
      rerender({ ordering: "-added" });
      rerender({ ordering: "-added", whole: true });
      expect(calls).toHaveLength(3);
      expect(result.current).toMatchObject({ phase: "idle", long: false });
    });

    it("asks again when it changes before the first answer", async () => {
      const { result, rerender } = setup(MAX, undefined, { ordering: "title" });
      rerender({ ordering: "added" });
      expect(calls[0].signal?.aborted).toBe(true);
      await answer(0, pageOf(1));
      expect(result.current.rows).toEqual([]);
      expect(calls[1].path).toContain("ordering=added&");
    });

    it("reloads when a refresh in the order before finds a list grown too long", async () => {
      const { result, rerender } = setup(MAX, undefined, { ordering: "title" });
      await answer(0, makePage(range(1, 2)));
      act(() => result.current.refresh());
      rerender({ ordering: "added" });
      expect(calls).toHaveLength(2);
      await answer(1, pageOf(1));
      expect(calls[2].path).toContain("ordering=added&page=1&");
      await answer(2, makePage([makeRow(7), makeRow(5)], { count: 9, has_next: true }));
      expect(result.current).toMatchObject({ phase: "idle", long: true });
      expect(idsOf(result.current.rows)).toEqual([7, 5]);
    });

    it("starts at the top again when the first page of a new order failed", async () => {
      const { result, rerender } = await long(2, { ordering: "title" });
      rerender({ ordering: "added" });
      await fail(2, new ApiError(502, "paperless_unreachable", "x"));
      expect(calls).toHaveLength(3);
      act(() => result.current.loadMore());
      expect(calls).toHaveLength(3);
      act(() => result.current.retry());
      expect(calls[3].path).toContain("ordering=added&page=1&");
    });

    it("loads an order again that was left before the answer to the next", async () => {
      const { result, rerender } = await long(2, { ordering: "title" });
      rerender({ ordering: "added" });
      rerender({ ordering: "title" });
      expect(calls[2].signal?.aborted).toBe(true);
      expect(calls[3].path).toContain("ordering=title&page=1&");
      await answer(3, pageOf(1));
      expect(result.current).toMatchObject({ phase: "idle", hasMore: true });
      expect(calls).toHaveLength(4);
    });

    it("loads other filters again that were left before their answer", async () => {
      const { result, rerender } = await loaded();
      rerender({ params: "query=b" });
      rerender({});
      expect(calls[1].signal?.aborted).toBe(true);
      expect(calls[2].path).toContain("query=a&");
      await answer(2, makePage([makeRow(1)]));
      expect(result.current).toMatchObject({ phase: "idle", stale: false });
    });
  });

  it("is loaded up to the limit when it has to be whole, and is long again after that", async () => {
    const { result, rerender } = await long(1, { ordering: "title" });
    rerender({ ordering: "title", whole: true });
    expect(calls[1].path).not.toContain("ordering");
    await answer(1, pageOf(1));
    await answer(2, pageOf(2));
    expect(result.current).toMatchObject({ phase: "idle", long: false, capped: true, hasMore: false });
    rerender({ ordering: "title" });
    expect(calls[3].path).toContain("ordering=title&page=1&");
    await answer(3, pageOf(1));
    expect(result.current).toMatchObject({ phase: "idle", long: true, capped: false, hasMore: true });
  });

  it("goes over to loading on demand when it grows past the limit while it loads", async () => {
    const { result } = setup(MAX);
    await answer(0, makePage(range(1, 2), { count: 4, has_next: true }));
    await answer(1, makePage(range(3, 4), { count: 5, page: 2, has_next: true }));
    expect(result.current).toMatchObject({ phase: "idle", long: true, capped: false, hasMore: true });
  });

  describe("refresh", () => {
    it("fetches the pages that are there again, and goes on after them", async () => {
      const { result } = await long(2);
      act(() => result.current.refresh());
      expect(result.current).toMatchObject({ phase: "refreshing", long: true });
      await answer(2, pageOf(1));
      await answer(3, pageOf(2));
      expect(calls).toHaveLength(4);
      expect(result.current).toMatchObject({ phase: "idle", long: true, hasMore: true });
      expect(result.current.rows).toHaveLength(4);
      act(() => result.current.loadMore());
      expect(calls[4].path).toContain("page=3&");
    });

    it("keeps its pages when it falls into the loading of the next one, or fails", async () => {
      const { result } = await long(2);
      act(() => result.current.loadMore());
      act(() => result.current.refresh());
      expect(calls[2].signal?.aborted).toBe(true);
      await answer(3, pageOf(1));
      await fail(4, new ApiError(502, "paperless_unreachable", "x"));
      expect(result.current.rows).toHaveLength(4);
      act(() => result.current.retry());
      expect(result.current.phase).toBe("refreshing");
      await answer(5, pageOf(1));
      await answer(6, pageOf(2));
      expect(result.current).toMatchObject({ phase: "idle", error: null });
      expect(result.current.rows).toHaveLength(4);
    });

    it("finds out again whether the list is long", async () => {
      const { result } = await long();
      act(() => result.current.refresh());
      await answer(1, makePage(range(1, 2), { count: 3, has_next: true }));
      await answer(2, makePage([makeRow(3)], { count: 3, page: 2 }));
      expect(result.current).toMatchObject({ long: false, hasMore: false, capped: false, total: 3 });
      act(() => result.current.refresh());
      await answer(3, pageOf(1));
      // Two pages were there.
      await answer(4, pageOf(2));
      expect(result.current).toMatchObject({ phase: "idle", long: true, hasMore: true, total: 9 });
      expect(calls).toHaveLength(5);
    });
  });

  describe("changes", () => {
    it("starts a refresh when a document drops out, for it moves the pages", async () => {
      const { result } = await long(1, {}, (row) => row.id !== 1);
      act(() => result.current.refreshRows([1]));
      await answer(1, makeRow(1));
      expect(result.current.phase).toBe("refreshing");
      expect(calls[2].path).toContain("page=1&");
    });

    /** Six documents, two on each page, in the order the server has them in now. */
    const pageFrom = (rows: DocumentRow[], page: number) =>
      makePage(rows.slice(2 * page - 2, 2 * page), { count: 6, page, has_next: page < 3 });

    it("starts a refresh when an edit moves a document, and leaves none out", async () => {
      const { result } = setup(MAX, undefined, { ordering: "title" });
      await answer(0, pageFrom(range(1, 6), 1));
      const renamed = makeRow(1, { title: "Z" });
      const server = [...range(2, 6), renamed];
      act(() => result.current.refreshRows([1]));
      await answer(1, renamed);
      expect(result.current.phase).toBe("refreshing");
      await answer(2, pageFrom(server, 1));
      for (const page of [2, 3]) {
        act(() => result.current.loadMore());
        await answer(page + 1, pageFrom(server, page));
      }
      expect(idsOf(result.current.rows)).toEqual([2, 3, 4, 5, 6, 1]);
      expect(result.current).toMatchObject({ hasMore: false, total: 6 });
    });

    it.each<[DocumentOrdering | null, Partial<DocumentRow>, "refreshing" | "idle"]>([
      ["title", { correspondent: 4 }, "idle"],
      ["-correspondent__name", { correspondent: 4 }, "refreshing"],
      ["-modified", { modified: "2026-02-01T10:00:00Z" }, "refreshing"],
      // The gateway's own order.
      [null, { title: "Z" }, "idle"],
      [null, { created: "2020-01-01" }, "refreshing"],
    ])("sorted by %s, after an edit of %o, is %s", async (ordering, edit, phase) => {
      const { result } = await long(1, { ordering });
      act(() => result.current.refreshRows([1]));
      await answer(1, makeRow(1, edit));
      expect(result.current.phase).toBe(phase);
      expect(result.current.rows[0]).toMatchObject(edit);
    });

    it("starts the refresh over when the edit falls into one", async () => {
      const { result } = await long(1, { ordering: "title" });
      act(() => result.current.refresh());
      act(() => result.current.refreshRows([1]));
      await answer(2, makeRow(1, { title: "Z" }));
      expect(calls[1].signal?.aborted).toBe(true);
      expect(calls[3].path).toContain("page=1&");
    });

    it("moves nothing in a list that is there to its end, nor in one loaded whole", async () => {
      const { result } = setup(MAX, undefined, { ordering: "title" });
      await answer(0, makePage(range(1, 4), { count: 5, has_next: true }));
      act(() => result.current.loadMore());
      await answer(1, makePage([makeRow(5)], { count: 5, page: 2 }));
      act(() => result.current.refreshRows([1]));
      await answer(2, makeRow(1, { title: "Z" }));
      expect(result.current).toMatchObject({ phase: "idle", long: true });

      const whole = setup(MAX, undefined, { ordering: "title" });
      await answer(3, makePage(range(1, 2)));
      act(() => whole.result.current.refreshRows([1]));
      await answer(4, makeRow(1, { title: "Z" }));
      expect(whole.result.current.phase).toBe("idle");
      expect(calls).toHaveLength(5);
    });

    it("leaves the place of a new document to the server", async () => {
      const { result } = await long();
      act(() => result.current.refreshRows([7]));
      await answer(1, makeRow(7));
      expect(idsOf(result.current.rows)).toEqual([1, 2]);
      expect(result.current.phase).toBe("refreshing");
    });

    it("keeps an edit made while the next page comes, and does not bring back what was deleted", async () => {
      const { result } = await long();
      act(() => result.current.loadMore());
      act(() => result.current.refreshRows([1]));
      act(() => result.current.removeRows([3]));
      await answer(2, makeRow(1, { title: "Edited" }));
      await answer(1, pageOf(2));
      expect(result.current.rows.map((row) => row.title)).toEqual(["Edited", "Document 2", "Document 4"]);
    });

    it("does not put an edited row on top that a refresh has found on a later page", async () => {
      const { result } = await long();
      act(() => result.current.refresh());
      act(() => result.current.refreshRows([1]));
      await answer(2, makeRow(1, { title: "Z" }));
      await answer(1, makePage(range(2, 3), { count: 9, has_next: true }));
      expect(idsOf(result.current.rows)).toEqual([2, 3]);
      expect(result.current.total).toBe(9);
    });
  });
});
