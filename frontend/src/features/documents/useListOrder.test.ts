import { act, renderHook } from "@testing-library/react";
import { makeSavedView } from "@/test/fixtures";
import type { SavedView } from "@/types";
import type { SortChoice } from "./prefs";
import { useListOrder } from "./useListOrder";

interface Props {
  view: SavedView | null;
  searching?: boolean;
  usual?: SortChoice | null;
}
const mount = (initialProps: Props) =>
  renderHook(({ view, searching = false, usual = null }: Props) => useListOrder(view, searching, usual, () => {}), {
    initialProps,
  });
const VIEW = makeSavedView(7, "Home", { ordering: "-added" });

it.each<[string, Props, SortChoice | null]>([
  ["the view", { view: VIEW }, { column: "added", direction: "desc" }],
  ["the usual one", { view: null, usual: { column: "title", direction: "asc" } }, { column: "title", direction: "asc" }],
  ["the default", { view: null }, { column: "created", direction: "desc" }],
  ["relevance", { view: null, searching: true }, null],
])("gives the same object for the same order: %s", (_, props, expected) => {
  const { result, rerender } = mount(props);
  const { sort } = result.current;
  expect(sort).toEqual(expected);
  // The list of views was loaded again, and the preferences were read again.
  rerender({ ...props, view: props.view && { ...props.view }, usual: props.usual && { ...props.usual } });
  expect(result.current.sort).toBe(sort);
});

it("gives the same object for an order that was chosen in a view, and another one for another order", () => {
  const { result, rerender } = mount({ view: VIEW });
  act(() => result.current.setSort({ column: "title", direction: "asc" }));
  const chosen = result.current.sort;
  expect(chosen).toEqual({ column: "title", direction: "asc" });
  rerender({ view: { ...VIEW } });
  expect(result.current.sort).toBe(chosen);
  act(() => result.current.setSort({ column: "title", direction: "desc" }));
  expect(result.current.sort).toEqual({ column: "title", direction: "desc" });
});
