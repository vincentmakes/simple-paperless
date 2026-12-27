import { act, renderHook, waitFor } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import type { DocumentRow } from "@/types";
import { makePage, makeRow } from "./testRows";
import { MAX_SINGLE_FETCHES, useDocuments } from "./useDocuments";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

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

function setup(max = 10_000, belongs: (row: DocumentRow) => boolean | null = () => true) {
  return renderHook(({ params }) => useDocuments(params, max, belongs), {
    initialProps: { params: "query=a" },
  });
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

it("stops at the cap and says so", async () => {
  const { result } = setup(3);
  await answer(0, makePage(range(1, 2), { count: 9, has_next: true }));
  await answer(1, makePage(range(3, 4), { count: 9, page: 2, has_next: true }));
  expect(result.current).toMatchObject({ phase: "idle", capped: true, total: 9 });
  expect(idsOf(result.current.rows)).toEqual([1, 2, 3]);
  expect(calls).toHaveLength(2);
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
