import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { pullDown, touchDown, touchTo, touchUp } from "@/test/touch";
import PullToRefresh, { type PullToRefreshProps } from "./PullToRefresh";

/** Twice the way of the mark, which has to come down 64 px. */
const FAR = 140;

afterEach(() => vi.useRealTimers());

const Page = (props: PullToRefreshProps) => (
  <div>
    <PullToRefresh {...props} />
    <div data-testid="list">
      <p>First row</p>
    </div>
  </div>
);
const setup = (props: Partial<PullToRefreshProps> = {}) => {
  const { onRefresh = vi.fn<PullToRefreshProps["onRefresh"]>() } = props;
  const view = renderWithProviders(<Page {...props} onRefresh={onRefresh} />);
  return { ...view, onRefresh, row: screen.getByText("First row"), list: screen.getByTestId("list") };
};
const spinner = () => screen.queryByRole("progressbar", { name: "Refreshing…" });

it("refreshes after a pull that went far enough, once the finger is lifted", () => {
  const { onRefresh, row } = setup();
  act(() => {
    touchDown(row);
    touchTo(row, [100, 100 + FAR]);
  });
  expect(onRefresh).not.toHaveBeenCalled();
  act(() => void touchUp(row));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(spinner()).toBeInTheDocument();
});

it("does nothing after a short pull, or one that went back up", () => {
  const { onRefresh, row } = setup();
  pullDown(row, 60);
  act(() => {
    touchDown(row);
    touchTo(row, [100, 100 + FAR]);
    touchTo(row, [100, 110]);
    touchUp(row);
  });
  expect(onRefresh).not.toHaveBeenCalled();
  expect(spinner()).not.toBeInTheDocument();
});

it("keeps the list from being dragged along, and only while it is pulled", () => {
  const { row } = setup();
  act(() => void touchDown(row));
  // `false`: the default was prevented.
  expect(touchTo(row, [100, 150])).toBe(false);
  act(() => void touchUp(row));

  // Up, and then down again: the list has the touch.
  act(() => void touchDown(row));
  expect(touchTo(row, [100, 60])).toBe(true);
  expect(touchTo(row, [100, 300])).toBe(true);
});

it("leaves a list alone that is scrolled down", () => {
  const { onRefresh, row, list } = setup();
  list.scrollTop = 30;
  act(() => void touchDown(row));
  expect(touchTo(row, [100, 100 + FAR])).toBe(true);
  act(() => void touchUp(row));
  expect(onRefresh).not.toHaveBeenCalled();
});

it("takes a movement to the side, and two fingers, for something else", () => {
  const { onRefresh, row } = setup();
  act(() => {
    touchDown(row);
    touchTo(row, [160, 120]);
    touchTo(row, [160, 100 + FAR]);
    touchUp(row);
    touchDown(row);
    touchTo(row, [100, 100 + FAR]);
    touchDown(row, [100, 100 + FAR], [200, 300]);
    touchUp(row);
  });
  expect(onRefresh).not.toHaveBeenCalled();
});

it("waits with its answer until the finger has gone somewhere", () => {
  const { onRefresh, row } = setup();
  // A finger never comes down still. One pixel to the side is not a swipe,
  act(() => {
    touchDown(row);
    touchTo(row, [101, 100]);
    touchTo(row, [101, 170]);
    touchTo(row, [101, 100 + FAR]);
    touchUp(row);
  });
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it("does not take a swipe for a pull that began a pixel further down", () => {
  const { onRefresh, row } = setup();
  act(() => void touchDown(row));
  // Held back, as it may become a pull: a scroll that has started cannot be stopped.
  expect(touchTo(row, [100, 101])).toBe(false);
  expect(touchTo(row, [40, 102])).toBe(true);
  expect(touchTo(row, [40, 100 + FAR])).toBe(true);
  act(() => void touchUp(row));
  expect(onRefresh).not.toHaveBeenCalled();
});

it("gives up when the browser scrolls already", () => {
  const { onRefresh, row } = setup();
  act(() => {
    touchDown(row);
    touchTo(row, [100, 150]);
    fireEvent.touchMove(row, { cancelable: false, touches: [{ clientX: 100, clientY: 100 + FAR }] });
  });
  expect(screen.getByTestId("pull-mark")).toHaveStyle({ opacity: "0" });
  act(() => void touchUp(row));
  expect(onRefresh).not.toHaveBeenCalled();
});

it("goes on with a touch whose element is taken away, as a placeholder is by the rows", () => {
  const { onRefresh, row } = setup();
  act(() => {
    touchDown(row);
    touchTo(row, [100, 150]);
  });
  // What it reports from now on does not come by the page any more.
  row.remove();
  act(() => void touchTo(row, [100, 100 + FAR]));
  expect(screen.getByTestId("pull-mark")).toHaveStyle({ opacity: "1" });
  act(() => void touchUp(row));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(spinner()).toBeInTheDocument();
});

it("shows the work until it is over, and starts no second one meanwhile", async () => {
  vi.useFakeTimers();
  let finish = () => {};
  const { onRefresh, row } = setup({ onRefresh: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))) });
  pullDown(row, FAR);
  pullDown(row, FAR);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  // Not gone in a blink either, when the answer is there at once.
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(spinner()).toBeInTheDocument();
  finish();
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(spinner()).not.toBeInTheDocument();
  pullDown(row, FAR);
  expect(onRefresh).toHaveBeenCalledTimes(2);
});

it("ends after a refresh that failed, which the page reports", async () => {
  vi.useFakeTimers();
  const { row } = setup({ onRefresh: () => Promise.reject(new Error("offline")) });
  pullDown(row, FAR);
  expect(spinner()).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(spinner()).not.toBeInTheDocument();
});

it("stays while the page says that it is refreshing, and does not come back for later work", async () => {
  vi.useFakeTimers();
  const onRefresh = vi.fn();
  const { rerender } = render(<Page onRefresh={onRefresh} />);
  pullDown(screen.getByText("First row"), FAR);
  rerender(<Page onRefresh={onRefresh} refreshing />);
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(spinner()).toBeInTheDocument();
  rerender(<Page onRefresh={onRefresh} />);
  expect(spinner()).not.toBeInTheDocument();
  rerender(<Page onRefresh={onRefresh} refreshing />);
  expect(spinner()).not.toBeInTheDocument();
});
