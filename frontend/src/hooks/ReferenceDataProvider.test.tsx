import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { makeBootstrap, makeCorrespondent, makeDocumentType, makeStoragePath, makeTag } from "@/test/fixtures";
import { makeAuth } from "@/test/render";
import type { Permission } from "@/types";
import ReferenceDataProvider from "./ReferenceDataProvider";
import { AuthContext, type AuthValue } from "./useAuth";
import { useReferenceData, useReferenceName } from "./useReferenceData";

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
  await act(() => result.current.data.refresh("tags"));
  expect(result.current.data.error).toMatchObject({ code: "paperless_error" });
  expect(result.current.data.tags).toHaveLength(1);
  answers["/tags"] = [];
  await act(() => result.current.data.refresh());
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
