import { act, renderHook } from "@testing-library/react";
import type { GridApi } from "ag-grid-community";
import { SCROLLER, UNPINNED_WIDTH } from "@/components/grid/agGridDom";
import { CHECKBOX_COLUMN_WIDTH } from "@/components/grid/GroupHeader";
import { DEFAULT_PREFS } from "./prefs";
import { useTitleSpace } from "./useTitleSpace";

/** The widths themselves come from the grid's style sheet: see "stays at the right edge" in the browser tests. */
const api = {} as GridApi;
let observed: { element: Element; report: () => void }[];
let room: number;
let scroller: HTMLElement;
let grid: { current: HTMLElement };

beforeEach(() => {
  observed = [];
  room = 1236;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private report: () => void) {}
      observe(element: Element) {
        observed.push({ element, report: this.report });
      }
      disconnect() {
        observed = observed.filter(({ report }) => report !== this.report);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    // The scroller's own includes its scroll bar and the pinned columns.
    return this === scroller ? 1295 : room;
  });
  grid = { current: document.createElement("div") };
  scroller = document.createElement("div");
  scroller.className = SCROLLER.slice(1);
  grid.current.append(scroller);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const setup = (initial: GridApi | null, checkboxes = false) =>
  renderHook(({ gridApi }) => useTitleSpace(grid, gridApi, DEFAULT_PREFS, checkboxes), {
    initialProps: { gridApi: initial },
  });

it("measures an element of its own that leaves out the scroll bar and the pinned columns", () => {
  const { result } = setup(api);
  expect(scroller.children).toHaveLength(1);
  const probe = scroller.children[0] as HTMLElement;
  expect(probe.style.cssText.replace(/\s/g, "")).toContain(`width:${UNPINNED_WIDTH}`.replace(/\s/g, ""));
  expect(probe).not.toBeVisible();
  expect(result.current.room).toBe(1236);
  // A scroll bar or a pinned column has come.
  room = 1192;
  expect(observed.map(({ element }) => element)).toEqual([probe]);
  act(() => observed[0].report());
  expect(result.current.room).toBe(1192);
});

it("leaves out the checkboxes", () => {
  expect(setup(api, true).result.current.room).toBe(1236 - CHECKBOX_COLUMN_WIDTH);
});

it("knows nothing before there is a grid, nor while the grid has no width", () => {
  const { result, rerender } = setup(null);
  expect(scroller.children).toHaveLength(0);
  expect(result.current.room).toBeNull();
  room = 0;
  rerender({ gridApi: api });
  expect(scroller.children).toHaveLength(1);
  expect(result.current.room).toBeNull();
});

it("takes the element away again", () => {
  const { unmount } = setup(api);
  unmount();
  expect(scroller.children).toHaveLength(0);
  expect(observed).toEqual([]);
});
