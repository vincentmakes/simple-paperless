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

it("goes by the list alone for which one is the default", async () => {
  const { result } = await mount({ ...A, is_default: true }, B);
  const defaults = () => result.current.views?.filter((view) => view.is_default).map(({ id }) => id);
  // Neither the answer to a new name nor the one to a new look says so.
  act(() => appEvents.emit("savedViewsChanged", { saved: { ...A, name: "A2" } }));
  act(() => appEvents.emit("savedViewsChanged", { saved: { ...A, display: { group_by: "tags" } } }));
  expect(defaults()).toEqual([A.id]);
  await act(async () => requests.at(-1)!.answer(A, { ...B, is_default: true }));
  expect(defaults()).toEqual([B.id]);
});

describe("the look of a view", () => {
  const [OLD, NEW] = [{ group_by: "year" }, { group_by: "tags" }];
  const look = (result: { current: ReturnType<typeof useSavedViews> }) => result.current.views?.[0].display;

  it("is kept when an answer that does not name it is shown", async () => {
    const { result, names } = await mount({ ...A, display: OLD });
    act(() => appEvents.emit("savedViewsChanged", { saved: { ...A, name: "A2" } }));
    expect(names()).toEqual(["A2"]);
    expect(look(result)).toEqual(OLD);
  });

  it("is the newest that was stored, not the one the list came with", async () => {
    const { result, names } = await mount({ ...A, display: OLD });
    // A look was stored while a rename was under way, and nothing is loaded again meanwhile.
    act(() => {
      appEvents.emit("savedViewsChanged", { saved: { ...A, display: NEW } });
      appEvents.emit("savedViewsChanged", { saved: { ...A, name: "A2" } });
    });
    expect(names()).toEqual(["A2"]);
    expect(look(result)).toEqual(NEW);
  });

  it("is the one of the list after that was loaded again", async () => {
    const { result } = await mount(A);
    act(() => appEvents.emit("savedViewsChanged", { saved: { ...A, display: OLD } }));
    await act(async () => requests.at(-1)!.answer({ ...A, display: NEW }));
    act(() => appEvents.emit("savedViewsChanged", { saved: { ...A, name: "A2" } }));
    expect(look(result)).toEqual(NEW);
  });
});
