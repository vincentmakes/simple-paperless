import { act, renderHook } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { makeSavedView } from "@/test/fixtures";
import { Providers } from "@/test/render";
import type { SavedView } from "@/types";
import { useSavedViews } from "./useSavedViews";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const [A, B, C] = [makeSavedView(1, "A"), makeSavedView(2, "B"), makeSavedView(3, "C")];

/** The requests for the list, in the order they were sent, each waiting for its answer. */
let requests: { answer: (...views: SavedView[]) => void; fail: () => void }[];
beforeEach(() => {
  requests = [];
  vi.mocked(api.get)
    .mockReset()
    .mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          requests.push({
            answer: (...results) => resolve({ count: results.length, results }),
            fail: () => reject(new ApiError(502, "upstream_unreachable", "No")),
          });
        }),
    );
});

const mount = async (...views: SavedView[]) => {
  const { result } = renderHook(() => useSavedViews(), { wrapper: Providers });
  await act(async () => requests[0].answer(...views));
  return { result, names: () => result.current.views?.map(({ name }) => name) };
};

it("keeps a change when the answer to an older request arrives right after it", async () => {
  const { result, names } = await mount(A, B);
  act(() => result.current.refetch());
  await act(async () => {
    appEvents.emit("savedViewsChanged", { saved: C });
    appEvents.emit("savedViewsChanged", { deleted: B.id });
    requests[1].answer(A, B);
  });
  expect(names()).toEqual(["A", "C"]);
  await act(async () => requests[2].answer(A, C));
  expect(names()).toEqual(["A", "C"]);
});

it("keeps a change made after an older answer arrived, and before it was shown", async () => {
  const { result, names } = await mount(A, B);
  act(() => result.current.refetch());
  await act(async () => {
    requests[1].answer(A, B);
    // Until the answer has gone through the hook; React renders after this.
    for (let i = 0; i < 5; i++) await Promise.resolve();
    appEvents.emit("savedViewsChanged", { saved: C });
    appEvents.emit("savedViewsChanged", { deleted: B.id });
  });
  expect(names()).toEqual(["A", "C"]);
});

it("keeps a change while the list cannot be loaded again", async () => {
  const { result, names } = await mount(A);
  act(() => appEvents.emit("savedViewsChanged", { saved: C }));
  await act(async () => requests[1].fail());
  expect(result.current.error).not.toBeNull();
  expect(names()).toEqual(["A", "C"]);
});

it("believes a list that was requested after the change", async () => {
  const { result, names } = await mount(A, B);
  act(() => appEvents.emit("savedViewsChanged", { saved: C }));
  act(() => appEvents.emit("savedViewsChanged", { deleted: B.id }));
  // Meanwhile somebody else deleted C, renamed A and made another B.
  await act(async () => requests.at(-1)!.answer({ ...A, name: "A2" }, B));
  expect(names()).toEqual(["A2", "B"]);
  act(() => result.current.refetch());
  await act(async () => requests.at(-1)!.answer(B));
  expect(names()).toEqual(["B"]);
});
