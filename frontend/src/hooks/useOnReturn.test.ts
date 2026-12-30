import { act, renderHook } from "@testing-library/react";
import { setVisibility } from "@/test/returnToApp";
import { useOnReturn } from "./useOnReturn";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const onReturn = vi.fn();
beforeEach(() => onReturn.mockReset());
const mount = () => renderHook(() => useOnReturn(onReturn));
const showPage = (persisted: boolean) =>
  act(() => {
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
  });
const leaveAndComeBack = () => {
  setVisibility("hidden");
  setVisibility("visible");
};

it("runs on a return after half a minute, and at most once in that time", () => {
  mount();
  vi.advanceTimersByTime(29_999);
  leaveAndComeBack();
  expect(onReturn).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  leaveAndComeBack();
  expect(onReturn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(29_999);
  leaveAndComeBack();
  expect(onReturn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  leaveAndComeBack();
  expect(onReturn).toHaveBeenCalledTimes(2);
});

it("does not run by itself, nor when the app is left", () => {
  mount();
  vi.advanceTimersByTime(60_000);
  expect(onReturn).not.toHaveBeenCalled();
  setVisibility("hidden");
  showPage(true);
  expect(onReturn).not.toHaveBeenCalled();
});

it("runs for a page the browser had kept, once with both events, and not for one it loads", () => {
  mount();
  vi.advanceTimersByTime(60_000);
  showPage(false);
  expect(onReturn).not.toHaveBeenCalled();
  showPage(true);
  expect(onReturn).toHaveBeenCalledTimes(1);
  leaveAndComeBack();
  expect(onReturn).toHaveBeenCalledTimes(1);
});

it("runs the newest callback, and nothing after the unmount", () => {
  const newest = vi.fn();
  const { rerender, unmount } = renderHook(({ run }) => useOnReturn(run), { initialProps: { run: onReturn } });
  rerender({ run: newest });
  vi.advanceTimersByTime(30_000);
  leaveAndComeBack();
  expect([onReturn.mock.calls.length, newest.mock.calls.length]).toEqual([0, 1]);
  unmount();
  vi.advanceTimersByTime(30_000);
  leaveAndComeBack();
  showPage(true);
  expect(newest).toHaveBeenCalledTimes(1);
});

it("does not run without a connection, and does not take that for a run", () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  mount();
  vi.advanceTimersByTime(30_000);
  leaveAndComeBack();
  expect(onReturn).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  leaveAndComeBack();
  expect(onReturn).toHaveBeenCalledTimes(1);
});
