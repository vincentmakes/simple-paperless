import { act, fireEvent, renderHook, screen } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { makeSavedView } from "@/test/fixtures";
import { Providers } from "@/test/render";
import { DEFAULT_PREFS } from "../prefs";
import { STORE_TIMEOUT_MS, useViewDisplays } from "./useViewDisplays";
import { displayOf } from "./viewDisplay";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const HOME = makeSavedView(7, "Home");
const DISPLAY = displayOf({ ...DEFAULT_PREFS, groupBy: "tags" });
const NOT_STORED = /^The view was saved, but its grouping and columns could not be stored/;
const put = vi.mocked(api.put);
const emitted = vi.fn();
let off = () => {};

/** How the request for the look ends, if the test ends it. Like the real one, it ends with its signal. */
let settle: { answer: () => void; fail: (err: unknown) => void };
beforeEach(() => {
  vi.useFakeTimers();
  emitted.mockReset();
  off = appEvents.on("savedViewsChanged", emitted);
  put.mockReset().mockImplementation(
    (_path, body, options) =>
      new Promise((resolve, reject) => {
        settle = { answer: () => resolve(body), fail: reject };
        options?.signal?.addEventListener("abort", () => reject(new DOMException("x", "AbortError")));
      }),
  );
});
afterEach(() => {
  off();
  vi.useRealTimers();
});

const start = async () => {
  const hook = renderHook(() => useViewDisplays([HOME]), { wrapper: Providers });
  await act(() => hook.result.current.inTurn(async () => HOME, (saved) => hook.result.current.store(saved, DISPLAY)));
  expect(put).toHaveBeenCalledTimes(1);
  emitted.mockClear();
  return hook;
};

it("gives up on a look that gets no answer, says so and goes on", async () => {
  const { result } = await start();
  const rename = vi.fn(async () => "renamed");
  let next: Promise<string>;
  await act(async () => void (next = result.current.inTurn(rename)));
  await act(() => vi.advanceTimersByTimeAsync(STORE_TIMEOUT_MS - 1));
  expect(rename).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  await expect(next!).resolves.toBe("renamed");
  expect(screen.getByText(NOT_STORED)).toBeInTheDocument();
  expect(result.current.displayFor(HOME)).toEqual(DISPLAY);
});

it("does not end a look that was answered in time", async () => {
  await start();
  await act(async () => settle.answer());
  await act(() => vi.advanceTimersByTimeAsync(STORE_TIMEOUT_MS));
  expect(put.mock.calls[0][2]?.signal?.aborted).toBe(false);
  expect(screen.queryByText(NOT_STORED)).not.toBeInTheDocument();
  expect(emitted).toHaveBeenCalledTimes(1);
});

it("says each time that an older look on the server stays, also when nothing is sent any more", async () => {
  put.mockRejectedValue(new ApiError(403, "permission_denied", "x"));
  const views = [{ ...HOME, display: { group_by: null } }, makeSavedView(9, "New")];
  const { result } = renderHook(() => useViewDisplays(views), { wrapper: Providers });
  const store = (view: (typeof views)[number]) => act(() => result.current.store(view, DISPLAY));
  for (let i = 0; i < 2; i++) {
    await store(HOME);
    expect(screen.getByText(NOT_STORED)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.queryByText(NOT_STORED)).not.toBeInTheDocument();
  }
  // Of the other one there is nothing older that could be shown.
  await store(views[1]);
  expect(screen.queryByText(NOT_STORED)).not.toBeInTheDocument();
  expect(put).toHaveBeenCalledTimes(1);
});

it.each([
  ["is stored", () => settle.answer()],
  ["fails", () => settle.fail(new ApiError(502, "paperless_unreachable", "x"))],
  ["is for a view that is gone", () => settle.fail(new ApiError(404, "not_found", "x"))],
  ["is refused", () => settle.fail(new ApiError(403, "permission_denied", "x"))],
  ["gets no answer", () => vi.advanceTimersByTime(STORE_TIMEOUT_MS)],
])("tells nobody when the page was left and the look %s", async (_, end) => {
  // The messages stay when the page goes, so it goes alone.
  const error = vi.spyOn(console, "error");
  let shown = true;
  let displays: ReturnType<typeof useViewDisplays>;
  const Page = () => {
    displays = useViewDisplays([{ ...HOME, display: { group_by: null } }]);
    return null;
  };
  const view = renderHook(() => null, { wrapper: () => <Providers>{shown && <Page />}</Providers> });
  await act(() => displays.inTurn(async () => HOME, (saved) => displays.store(saved, DISPLAY)));
  emitted.mockClear();
  shown = false;
  view.rerender();
  // It is not aborted: the server may as well have it.
  expect(put.mock.calls[0][2]?.signal?.aborted).toBe(false);
  await act(async () => end());
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(emitted).not.toHaveBeenCalled();
  expect(screen.queryByText(NOT_STORED)).not.toBeInTheDocument();
  expect(error).not.toHaveBeenCalled();
});
