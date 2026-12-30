import { act, renderHook, waitFor } from "@testing-library/react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { makeBootstrap, makeCorrespondent, makeDocumentType, makeStoragePath, makeTag } from "@/test/fixtures";
import { makeAuth } from "@/test/render";
import type { DocumentCounts, Permission } from "@/types";
import ReferenceDataProvider from "./ReferenceDataProvider";
import { AuthContext, type AuthValue } from "./useAuth";
import { useLookUpDocuments, useReferenceData, useReferenceName } from "./useReferenceData";

vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);
const get = vi.mocked(api.get);

const COUNTS = "/documents/counts";
/** Every item of the lists below, with other numbers than the lists have. */
const counts = (tags: Record<number, number> = { 1: 30 }): DocumentCounts => ({
  tags,
  correspondents: { 7: 31 },
  document_types: { 2: 32 },
  storage_paths: { 11: 33 },
});

let answers: Record<string, unknown>;
beforeEach(() => {
  answers = {
    "/tags": [makeTag(1, "Invoice")],
    "/correspondents": [makeCorrespondent(7, "City Power")],
    "/document-types": [makeDocumentType(2, "Bill")],
    "/storage-paths": [makeStoragePath(11, "Finance/Bank")],
    [COUNTS]: counts(),
  };
  get.mockReset();
  get.mockImplementation(async (path) => {
    const answer = answers[path];
    if (answer instanceof Error) throw answer;
    return path === COUNTS ? answer : { results: answer };
  });
});

const asked = (path: string) => get.mock.calls.filter(([p]) => p === path).length;

function mount(permissions?: Permission[], overrides: Partial<AuthValue> = {}) {
  const auth: AuthValue = makeAuth({
    ...(permissions && { bootstrap: makeBootstrap({ permissions }) }),
    ...overrides,
  });
  return renderHook(() => ({ data: useReferenceData(), nameOf: useReferenceName() }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <AuthContext.Provider value={auth}>
        <ReferenceDataProvider>{children}</ReferenceDataProvider>
      </AuthContext.Provider>
    ),
  });
}

it("loads each list once and resolves ids", async () => {
  const { result } = mount();
  expect(result.current.data.loading).toBe(true);
  await waitFor(() => expect(result.current.data.loading).toBe(false));
  expect(get.mock.calls.map(([path]) => path).sort()).toEqual([
    "/correspondents", "/document-types", COUNTS, "/storage-paths", "/tags",
  ]);
  expect(result.current.data.byId.documentTypes.get(2)?.name).toBe("Bill");
  expect(result.current.nameOf("correspondents", 7)).toBe("City Power");
  expect(result.current.nameOf("correspondents", null)).toBeNull();
  expect(result.current.nameOf("correspondents", 99)).toBe("Unknown (#99)");
  expect(result.current.nameOf("storagePaths", 11)).toBe("Finance/Bank");
  expect(result.current.nameOf("storagePaths", null)).toBeNull();
  expect(result.current.nameOf("storagePaths", 99)).toBe("Not visible to you");
});

describe("an id that is not in the list", () => {
  const using = (storage_path: number | null, tags: number[] = []) => ({
    tags, correspondent: null, document_type: null, storage_path,
  });
  function mountUsing(...documents: ReturnType<typeof using>[]) {
    const auth = makeAuth();
    const seen: (string | null)[] = [];
    const view = renderHook(
      ({ documents }) => {
        useLookUpDocuments(documents);
        const data = useReferenceData();
        const nameOf = useReferenceName();
        // What can be painted: a render that a layout effect replaces at once cannot.
        const name = nameOf("storagePaths", 20);
        const latest = useRef(name);
        useLayoutEffect(() => {
          latest.current = name;
          queueMicrotask(() => {
            if (seen.at(-1) !== latest.current) seen.push(latest.current);
          });
        }, [name]);
        return { data, nameOf };
      },
      {
        initialProps: { documents },
        wrapper: ({ children }: { children: ReactNode }) => (
          <AuthContext.Provider value={auth}>
            <ReferenceDataProvider>{children}</ReferenceDataProvider>
          </AuthContext.Provider>
        ),
      },
    );
    return { ...view, seen };
  }
  const settled = async () => {
    for (let i = 0; i < 5; i += 1) await act(async () => {});
  };

  it("is looked for once, and only then called hidden", async () => {
    const { result, rerender, seen } = mountUsing(using(20));
    expect(result.current.nameOf("storagePaths", 20)).toBe("Loading…");
    await waitFor(() => expect(result.current.nameOf("storagePaths", 20)).toBe("Not visible to you"));
    expect(seen).toEqual(["Loading…", "Not visible to you"]);
    expect([asked("/storage-paths"), asked("/tags")]).toEqual([2, 1]);
    // The same documents again, also after an answer of the server, ask no more.
    rerender({ documents: [using(20), using(11)] });
    await act(() => result.current.data.refresh("tags"));
    await settled();
    expect(asked("/storage-paths")).toBe(2);
    // Another one does.
    rerender({ documents: [using(20), using(21)] });
    expect(result.current.nameOf("storagePaths", 21)).toBe("Loading…");
    expect(result.current.nameOf("storagePaths", 20)).toBe("Not visible to you");
    await settled();
    expect(result.current.nameOf("storagePaths", 21)).toBe("Not visible to you");
    expect(asked("/storage-paths")).toBe(3);
  });

  it("gets its name when it was created after the list was loaded", async () => {
    const { result, rerender, seen } = mountUsing(using(11));
    await waitFor(() => expect(result.current.data.loading).toBe(false));
    answers["/storage-paths"] = [makeStoragePath(20, "New")];
    answers["/tags"] = [makeTag(9, "Fresh")];
    seen.length = 0;
    rerender({ documents: [using(20, [9])] });
    await waitFor(() => expect(result.current.nameOf("storagePaths", 20)).toBe("New"));
    expect(seen).toEqual(["Loading…", "New"]);
    expect(result.current.nameOf("tags", 9)).toBe("Fresh");
    expect(asked("/correspondents")).toBe(1);
  });

  it("is found by an explicit refresh later on", async () => {
    const { result } = mountUsing(using(20));
    await waitFor(() => expect(result.current.nameOf("storagePaths", 20)).toBe("Not visible to you"));
    answers["/storage-paths"] = [makeStoragePath(20, "Now shared")];
    await act(() => result.current.data.refresh());
    expect(result.current.nameOf("storagePaths", 20)).toBe("Now shared");
  });

  it("is not called hidden when the list could not be loaded", async () => {
    answers["/storage-paths"] = new ApiError(502, "paperless_error", "x");
    const { result } = mountUsing(using(20));
    await waitFor(() => expect(result.current.nameOf("storagePaths", 20)).toBe("Unknown"));
    await settled();
    expect(asked("/storage-paths")).toBe(2);
  });
});

it("does not ask for what the user may not see", async () => {
  const { result } = mount(["view_tag"]);
  await waitFor(() => expect(result.current.data.loading).toBe(false));
  expect(get.mock.calls.map(([path]) => path)).toEqual(["/tags"]);
  expect(result.current.data).toMatchObject({
    correspondents: [],
    storagePaths: [],
    error: null,
  });
});

it("keeps what it has when a refresh fails, and recovers", async () => {
  const { result } = mount();
  await waitFor(() => expect(result.current.data.loading).toBe(false));
  answers["/tags"] = new ApiError(502, "paperless_error", "x");
  // Whoever asked for it is told, and can say so.
  expect(await act(() => result.current.data.refresh("tags"))).toMatchObject({ code: "paperless_error" });
  expect(result.current.data.error).toMatchObject({ code: "paperless_error" });
  expect(result.current.data.tags).toHaveLength(1);
  answers["/tags"] = [];
  expect(await act(() => result.current.data.refresh())).toBeNull();
  expect(result.current.data).toMatchObject({ error: null, tags: [] });
});

it("reloads the list an event names", async () => {
  const { result } = mount();
  await waitFor(() => expect(result.current.data.loading).toBe(false));
  get.mockClear();
  answers["/tags"] = [makeTag(1, "Invoice"), makeTag(5, "Paid")];
  act(() => appEvents.emit("referenceDataChanged", { kind: "tags" }));
  await waitFor(() => expect(result.current.data.tags).toHaveLength(2));
  expect(get.mock.calls.map(([path]) => path).sort()).toEqual([COUNTS, "/tags"]);
});

describe("how many documents an item has", () => {
  const tagCount = (data: { tags: { document_count: number }[] }) => data.tags[0]?.document_count;

  it("is what the documents say, not the lists, for each kind", async () => {
    // The lists count old versions of documents as well.
    answers["/tags"] = [makeTag(1, "Inbox", { document_count: 5 }), makeTag(2, "New", { document_count: 4 })];
    answers[COUNTS] = counts({ 1: 0, 99: 7 });
    const { result } = mount();
    await waitFor(() => expect(result.current.data.documentTypes[0]?.document_count).toBe(32));
    const { tags, correspondents, storagePaths, byId } = result.current.data;
    // One that is not named has none, and one that no list knows is left alone.
    expect(tags.map(({ id, document_count }) => [id, document_count])).toEqual([[1, 0], [2, 0]]);
    expect(byId.tags.get(1)?.document_count).toBe(0);
    expect([correspondents[0].document_count, storagePaths[0].document_count]).toEqual([31, 33]);
  });

  it("is what the lists say when it cannot be loaded, without an error", async () => {
    answers["/tags"] = [makeTag(1, "Inbox", { document_count: 5 })];
    answers[COUNTS] = new ApiError(502, "paperless_error", "x");
    const { result } = mount();
    await waitFor(() => expect(asked(COUNTS)).toBe(1));
    await waitFor(() => expect(result.current.data.loading).toBe(false));
    expect(tagCount(result.current.data)).toBe(5);
    expect(result.current.data.error).toBeNull();
    expect(await act(() => result.current.data.refresh())).toBeNull();
  });

  it("stays as it was last known when it cannot be loaded again", async () => {
    const { result } = mount();
    await waitFor(() => expect(tagCount(result.current.data)).toBe(30));
    answers[COUNTS] = new ApiError(502, "paperless_error", "x");
    await act(() => result.current.data.refresh());
    expect(asked(COUNTS)).toBe(2);
    expect(tagCount(result.current.data)).toBe(30);
  });

  it("is not asked for by someone who may not see documents", async () => {
    answers["/tags"] = [makeTag(1, "Inbox", { document_count: 5 })];
    const { result } = mount(["view_tag"]);
    await waitFor(() => expect(tagCount(result.current.data)).toBe(5));
    act(() => appEvents.emit("referenceDataChanged", {}));
    await waitFor(() => expect(asked("/tags")).toBe(2));
    expect(asked(COUNTS)).toBe(0);
  });

  it("does not wait for the counts to show the names", async () => {
    get.mockImplementation(async (path) => (path === COUNTS ? new Promise(() => {}) : { results: answers[path] }));
    const { result } = mount();
    await waitFor(() => expect(result.current.data.loading).toBe(false));
    expect(result.current.nameOf("tags", 1)).toBe("Invoice");
  });

  it("takes the newest answer, also when an older one comes last", async () => {
    const pending: ((value: DocumentCounts) => void)[] = [];
    get.mockImplementation(async (path) =>
      path === COUNTS ? new Promise((resolve) => pending.push(resolve)) : { results: answers[path] },
    );
    const { result } = mount();
    await waitFor(() => expect(result.current.data.loading).toBe(false));
    await act(() => result.current.data.refresh());
    expect(pending).toHaveLength(2);
    await act(async () => pending[1](counts({ 1: 2 })));
    expect(tagCount(result.current.data)).toBe(2);
    await act(async () => pending[0](counts({ 1: 1 })));
    expect(tagCount(result.current.data)).toBe(2);
  });

  it("is loaded again with the list for an id that is new", async () => {
    const { result } = mount();
    await waitFor(() => expect(tagCount(result.current.data)).toBe(30));
    answers["/tags"] = [makeTag(1, "Invoice"), makeTag(9, "Fresh")];
    answers[COUNTS] = counts({ 1: 30, 9: 1 });
    act(() => result.current.data.lookUp({ tags: [9] }));
    await waitFor(() => expect(result.current.data.byId.tags.get(9)?.document_count).toBe(1));
    expect([asked(COUNTS), asked("/tags"), asked("/correspondents")]).toEqual([2, 2, 1]);
  });

  describe("as time goes by", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    it("follows changes to documents, once for a burst of them, and leaves the lists alone", async () => {
      const { result } = mount();
      await pass(0);
      expect(tagCount(result.current.data)).toBe(30);
      get.mockClear();
      answers[COUNTS] = counts({ 1: 27 });
      for (const id of [1, 2, 3]) {
        act(() => appEvents.emit("documentsChanged", { ids: [id] }));
        await pass(200);
      }
      expect(get).not.toHaveBeenCalled();
      await pass(99);
      expect(get).not.toHaveBeenCalled();
      await pass(1);
      expect(get.mock.calls.map(([path]) => path)).toEqual([COUNTS]);
      expect(tagCount(result.current.data)).toBe(27);
    });

    it("asks once when a list changes right after documents", async () => {
      mount();
      await pass(0);
      get.mockClear();
      act(() => appEvents.emit("documentsChanged", {}));
      act(() => appEvents.emit("referenceDataChanged", { kind: "tags" }));
      await pass(1000);
      expect(get.mock.calls.map(([path]) => path).sort()).toEqual([COUNTS, "/tags"]);
    });

    it("asks for nothing after the session, and nothing once it is gone", async () => {
      const session = new AbortController();
      const { unmount } = mount(undefined, { sessionSignal: session.signal });
      await pass(0);
      get.mockClear();
      act(() => appEvents.emit("documentsChanged", {}));
      session.abort();
      await pass(1000);
      expect(get).not.toHaveBeenCalled();

      const other = mount();
      await pass(0);
      get.mockClear();
      act(() => appEvents.emit("documentsChanged", {}));
      other.unmount();
      unmount();
      await pass(1000);
      expect(get).not.toHaveBeenCalled();
    });

    it("is refreshed with the lists only when they are older than half a minute", async () => {
      const { result } = mount();
      await pass(29_000);
      get.mockClear();
      act(() => result.current.data.refreshIfStale());
      await pass(0);
      expect(get).not.toHaveBeenCalled();
      await pass(1000);
      act(() => result.current.data.refreshIfStale());
      await pass(0);
      expect(get).toHaveBeenCalledTimes(5);
      // Which makes them new again.
      act(() => result.current.data.refreshIfStale());
      await pass(0);
      expect(get).toHaveBeenCalledTimes(5);
    });
  });
});
