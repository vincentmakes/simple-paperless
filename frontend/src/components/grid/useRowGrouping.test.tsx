import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ColDef } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useMemo, useState } from "react";
import "@/lib/agGridSetup";
import { displayColumns } from "./displayColumns";
import { GroupHeaderContext } from "./groupHeaderContext";
import { NOT_SET_KEY, type GroupAxis } from "./rowGrouping";
import { createSelectionStore, type SelectionStore } from "./selection";
import { useGridLocaleText } from "./useGridLocaleText";
import { useRowGrouping } from "./useRowGrouping";

/** The real grid, laid out by hand: jsdom gives nothing a size. */

interface Row {
  id: number;
  title: string;
  tags: string[];
}
const ROWS: Row[] = [
  { id: 1, title: "Cheese", tags: ["home", "work"] },
  { id: 2, title: "Apples", tags: [] },
  { id: 3, title: "Bread", tags: ["work"] },
  { id: 4, title: "Dates", tags: ["work"] },
];
const AXIS: GroupAxis<Row> = {
  key: "tags",
  label: "Tags",
  notSetLabel: "No tags",
  groupKeysOf: (row) => row.tags,
  vocab: [
    { key: "work", label: "Work" },
    { key: "home", label: "Home" },
  ],
};
const COLUMNS: ColDef<Row>[] = displayColumns<Row>([
  {
    colId: "title",
    field: "title",
    valueFormatter: ({ value }) => String(value),
    cellRenderer: ({ value }: { value: string }) => (
      <>
        <button>{`act on ${value}`}</button>
        <span>{value}</span>
      </>
    ),
  },
]);

/** A column beside the others, as the inbox list has one. */
const WITH_PINNED: ColDef<Row>[] = [
  ...COLUMNS,
  { colId: "act", headerName: "Act", pinned: "right", cellRenderer: () => <button>act</button> },
];

const onActivate = vi.fn();
const onKeyboardFocus = vi.fn();
let store: SelectionStore;
/**
 * Texts for screen readers that the grid asked for and has only in its own
 * English. The panel with the pages does not count: built in any case, never shown.
 */
const untranslated = new Set<string>();

function Harness({ axis = AXIS, pinned = false }: { axis?: GroupAxis<Row> | null; pinned?: boolean }) {
  const [keys, setKeys] = useState<string[]>([]);
  const localeText = useGridLocaleText();
  const collapsed = useMemo(() => new Set(keys), [keys]);
  const grouping = useRowGrouping<Row>({
    rows: ROWS,
    axis,
    collapsed,
    onCollapsedChange: (next) => setKeys([...next]),
    selection: store,
    headerHeight: 40,
    rowHeight: 40,
    onActivate,
    onKeyboardFocus,
  });
  return (
    <GroupHeaderContext.Provider value={grouping.headerActions}>
      <button onClick={grouping.collapseAll}>collapse all</button>
      <button onClick={grouping.expandAll}>expand all</button>
      <button onClick={() => grouping.api?.applyColumnState({ state: [{ colId: "title", sort: "asc" }] })}>
        ascending
      </button>
      <button onClick={() => grouping.api?.applyColumnState({ state: [{ colId: "title", sort: "desc" }] })}>
        descending
      </button>
      <AgGridReact<Row>
        {...grouping.gridProps}
        columnDefs={pinned ? WITH_PINNED : COLUMNS}
        getLocaleText={({ key, defaultValue }) => {
          if (/^aria(?!PageSize|Pagination)/.test(key) && !(key in localeText)) untranslated.add(key);
          return localeText[key] ?? defaultValue;
        }}
        domLayout="print"
        ensureDomOrder
        suppressColumnVirtualisation
      />
    </GroupHeaderContext.Provider>
  );
}

const order = () =>
  [...document.querySelectorAll(".ag-row")]
    .sort((a, b) => Number(a.getAttribute("row-index")) - Number(b.getAttribute("row-index")))
    .map((row) => row.getAttribute("row-id"));
const rowById = (id: string) => document.querySelector<HTMLElement>(`.ag-row[row-id="${id}"]`)!;
const box = (id: string) => within(rowById(id)).getByRole("checkbox");
const HEADER = { none: `header:tags:${NOT_SET_KEY}`, work: "header:tags:work", home: "header:tags:home" };

async function setup(axis?: GroupAxis<Row> | null, pinned?: boolean) {
  store = createSelectionStore();
  onActivate.mockClear();
  onKeyboardFocus.mockClear();
  render(<Harness axis={axis} pinned={pinned} />);
  await screen.findAllByText("Cheese");
  return userEvent.setup();
}

it("groups, and sorts inside the groups with every header on top", async () => {
  const user = await setup();
  await user.click(screen.getByText("ascending"));
  await waitFor(() =>
    expect(order()).toEqual([
      HEADER.none, `${NOT_SET_KEY}:2`,
      HEADER.work, "work:3", "work:1", "work:4",
      HEADER.home, "home:1",
    ]),
  );
  await user.click(screen.getByText("descending"));
  await waitFor(() =>
    expect(order()).toEqual([
      HEADER.none, `${NOT_SET_KEY}:2`,
      HEADER.work, "work:4", "work:1", "work:3",
      HEADER.home, "home:1",
    ]),
  );
});

it("collapses one group, all of them, and opens them again", async () => {
  const user = await setup();
  await screen.findByRole("button", { name: "Collapse Work" });
  await user.click(screen.getByRole("button", { name: "Collapse Work" }));
  await waitFor(() => expect(order()).not.toContain("work:1"));
  expect(order()).toContain("home:1");
  const chevron = await screen.findByRole("button", { name: "Expand Work" });
  expect(chevron).toHaveAttribute("aria-expanded", "false");

  await user.click(screen.getByText("collapse all"));
  await waitFor(() => expect(order()).toEqual([HEADER.none, HEADER.work, HEADER.home]));
  await user.click(screen.getByText("expand all"));
  await waitFor(() => expect(order()).toHaveLength(8));
});

it("ticks a row in every group it is in, and counts it once", async () => {
  const user = await setup();
  await user.click(box("home:1"));
  expect([...store.get()]).toEqual([1]);
  await waitFor(() => expect(box("work:1")).toBeChecked());
  expect(box("work:3")).not.toBeChecked();
  const work = await screen.findByRole("checkbox", { name: "Select all in Work" });
  expect(work).toHaveAttribute("data-indeterminate", "true");
  expect(screen.getByRole("checkbox", { name: "Select all in Home" })).toBeChecked();

  await user.click(box("work:1"));
  await waitFor(() => expect(box("home:1")).not.toBeChecked());
  expect(store.get().size).toBe(0);
});

it("selects a whole group, also while it is collapsed, and keeps it when it opens", async () => {
  const user = await setup();
  await user.click(await screen.findByRole("button", { name: "Collapse Work" }));
  await user.click(await screen.findByRole("checkbox", { name: "Select all in Work" }));
  expect([...store.get()].sort()).toEqual([1, 3, 4]);
  await user.click(await screen.findByRole("button", { name: "Expand Work" }));
  await waitFor(() => expect(box("work:3")).toBeChecked());
  expect(box("home:1")).toBeChecked();
});

it("selects every row from the column heading", async () => {
  const user = await setup();
  const all = await screen.findByRole("checkbox", { name: "Select all documents" });
  await user.click(all);
  expect(store.get().size).toBe(4);
  act(() => store.toggle([2], false));
  await waitFor(() => expect(all).toHaveAttribute("data-indeterminate", "true"));
});

it("opens a row on click, but not a header or a checkbox", async () => {
  const user = await setup();
  await user.click(within(rowById("work:3")).getByText("Bread"));
  expect(onActivate).toHaveBeenCalledTimes(1);
  expect(onActivate.mock.calls[0][0]).toMatchObject({ id: 3 });
  await user.click(box("work:3"));
  await user.click(within(rowById(HEADER.work)).getByText("Work"));
  expect(onActivate).toHaveBeenCalledTimes(1);
});

it("says how a row was activated", async () => {
  const user = await setup();
  const bread = within(rowById("work:3")).getByText("Bread");
  await user.dblClick(bread);
  expect(onActivate.mock.calls.map(([, how]) => how)).toEqual(["click", "click", "doubleClick"]);
  await user.keyboard("{Enter}");
  expect(onActivate).toHaveBeenLastCalledWith(expect.objectContaining({ id: 3, __rowId: "work:3" }), "enter");
});

it("leaves clicks and keys on a control inside a cell to the control", async () => {
  const user = await setup();
  const button = within(rowById("work:3")).getByRole("button", { name: "act on Bread" });
  await user.dblClick(button);
  button.focus();
  await user.keyboard("{Enter}");
  expect(onActivate).not.toHaveBeenCalled();
});

it("reports the row the arrow keys go to, but neither a header nor the mouse", async () => {
  const user = await setup();
  await user.click(within(rowById("work:1")).getByText("Cheese"));
  expect(onKeyboardFocus).not.toHaveBeenCalled();
  await user.keyboard("{ArrowDown}");
  expect(onKeyboardFocus).toHaveBeenCalledTimes(1);
  expect(onKeyboardFocus.mock.lastCall?.[0]).toMatchObject({ id: 3, __rowId: "work:3" });
  await user.keyboard("{ArrowUp}{ArrowUp}");
  // The second one went to the header of the group.
  expect(onKeyboardFocus).toHaveBeenCalledTimes(2);
  expect(onKeyboardFocus.mock.lastCall?.[0]).toMatchObject({ __rowId: "work:1" });
});

it("selects with Space from any cell, and with Shift up to there", async () => {
  const user = await setup();
  await user.click(within(rowById(`${NOT_SET_KEY}:2`)).getByText("Apples"));
  await user.keyboard(" ");
  expect([...store.get()]).toEqual([2]);
  // Over the header of the next group, to its second row.
  await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{Shift>} {/Shift}");
  expect([...store.get()].sort()).toEqual([1, 2, 3]);
  await user.keyboard(" ");
  expect([...store.get()].sort()).toEqual([1, 2]);
});

it("is a plain grid without an axis", async () => {
  await setup(null);
  expect(order()).toEqual(["1", "2", "3", "4"]);
});

it("says everything in the app's own words", async () => {
  const user = await setup();
  const name = "Press Space to select this document or take it out of the selection";
  expect(box("work:1")).toHaveAccessibleName(`${name} (not selected)`);
  await user.click(box("work:1"));
  await waitFor(() => expect(box("work:1")).toHaveAccessibleName(`${name} (selected)`));
  // Moving onto a heading or a row makes the grid announce what can be done there.
  act(() => screen.getByRole("columnheader", { name: "Title" }).focus());
  expect(await screen.findByText(/Press Enter to sort/)).toBeInTheDocument();
  await user.keyboard("{Enter}{ArrowDown}{ArrowDown} ");
  await waitFor(() => expect(store.get().size).toBe(2));
  expect([...untranslated]).toEqual([]);
});

it("has our own texts and leaves the buttons alone in a pinned column too", async () => {
  const user = await setup(undefined, true);
  await user.click(screen.getAllByRole("button", { name: "act" })[0]);
  expect(onActivate).not.toHaveBeenCalled();
  act(() => screen.getByRole("columnheader", { name: "Act" }).focus());
  await user.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
  expect([...untranslated]).toEqual([]);
});
