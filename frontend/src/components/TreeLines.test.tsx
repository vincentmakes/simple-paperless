import { render, screen } from "@testing-library/react";
import TreeLines from "./TreeLines";

const drawn = (...lines: boolean[]) => {
  const { unmount } = render(<TreeLines lines={lines} />);
  const columns = [...(screen.queryByTestId("tree-lines")?.children ?? [])];
  const kinds = columns.map((column) => column.getAttribute("data-line"));
  unmount();
  return kinds;
};

it("draws nothing at the top", () => {
  expect(drawn()).toEqual([]);
});

it("turns into the row in its own column, and passes by where a level above goes on", () => {
  expect(drawn(true)).toEqual(["branch"]);
  expect(drawn(false)).toEqual(["last"]);
  expect(drawn(true, false, true)).toEqual(["through", "none", "branch"]);
});

it("has no more columns than rows are moved in", () => {
  expect(drawn(true, false, true, false)).toEqual(["through", "none", "through", "last"]);
  expect(drawn(true, false, true, false, false)).toEqual(["through", "none", "through", "last"]);
  // The last column stands for two levels here, and the outer one goes on.
  expect(drawn(true, false, true, true, false)).toEqual(["through", "none", "through", "branch"]);
});

it("is nothing to a screen reader", () => {
  render(<TreeLines lines={[true]} />);
  expect(screen.getByTestId("tree-lines")).toHaveAttribute("aria-hidden", "true");
});
