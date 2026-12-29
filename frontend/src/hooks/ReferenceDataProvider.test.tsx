import { act, renderHook, waitFor } from "@testing-library/react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { makeBootstrap, makeCorrespondent, makeDocumentType, makeStoragePath, makeTag } from "@/test/fixtures";
import { makeAuth } from "@/test/render";
import type { Permission } from "@/types";
import ReferenceDataProvider from "./ReferenceDataProvider";
import { AuthContext, type AuthValue } from "./useAuth";
import { useLookUpDocuments, useReferenceData, useReferenceName } from "./useReferenceData";

vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);
const get = vi.mocked(api.get);

let answers: Record<string, unknown>;
beforeEach(() => {
  answers = {
    "/tags": [makeTag(1, "Invoice")],
    "/correspondents": [makeCorrespondent(7, "City Power")],
    "/document-types": [makeDocumentType(2, "Bill")],
    "/storage-paths": [makeStoragePath(11, "Finance/Bank")],
  };
  get.mockReset();
  get.mockImplementation(async (path) => {
    const answer = answers[path];
    if (answer instanceof Error) throw answer;
    return { results: answer };
  });
});

function mount(permissions?: Permission[]) {
  const auth: AuthValue = makeAuth(
    permissions ? { bootstrap: makeBootstrap({ permissions }) } : {},
  );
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
  expect(get).toHaveBeenCalledTimes(4);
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
  const asked = (path: string) => get.mock.calls.filter(([p]) => p === path).length;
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
  expect(get.mock.calls.map(([path]) => path)).toEqual(["/tags"]);
});
