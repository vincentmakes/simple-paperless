import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ColDef } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useMemo, useState } from "react";
import "@/lib/agGridSetup";
import GroupHeader from "./GroupHeader";
import { GroupHeaderContext } from "./groupHeaderContext";
import type { GroupAxis, GroupInfo } from "./rowGrouping";
import { createSelectionStore } from "./selection";
import { useRowGrouping } from "./useRowGrouping";

/** The real grid with nested groups; `useRowGrouping.test.tsx` has the flat ones. */
interface Row {
  id: number;
  title: string;
  place: string;
}
const ROWS: Row[] = [
  { id: 1, title: "Lease", place: "home" },
  { id: 2, title: "Power bill", place: "utilities" },
  { id: 3, title: "Statement", place: "bank" },
];
const AXIS: GroupAxis<Row> = {
  key: "place",
  label: "Place",
  notSetLabel: "Nowhere",
  nested: true,
  groupKeysOf: (row) => [row.place],
  vocab: [
    { key: "finance", label: "Finance" },
    { key: "bank", label: "Bank", parent: "finance" },
    { key: "home", label: "Home" },
    { key: "utilities", label: "Utilities", parent: "home" },
  ],
};
/** The same groups, but side by side. */
const FLAT_AXIS: GroupAxis<Row> = { ...AXIS, nested: false };
const COLUMNS: ColDef<Row>[] = [{ field: "title" }];
const store = createSelectionStore();

function Harness({ axis = AXIS, columns = COLUMNS }: { axis?: GroupAxis<Row>; columns?: ColDef<Row>[] }) {
  const [keys, setKeys] = useState<string[]>([]);
  const collapsed = useMemo(() => new Set(keys), [keys]);
  const grouping = useRowGrouping<Row>({
    rows: ROWS,
    axis,
    collapsed,
    onCollapsedChange: (next) => setKeys([...next]),
    selection: store,
    headerHeight: 40,
    rowHeight: 40,
    onActivate: () => {},
  });
  return (
    <GroupHeaderContext.Provider value={grouping.headerActions}>
      <button onClick={grouping.collapseAll}>collapse all</button>
      <button onClick={grouping.expandAll}>expand all</button>
      <AgGridReact<Row> {...grouping.gridProps} columnDefs={columns} domLayout="print" ensureDomOrder />
      {grouping.stickyBars}
    </GroupHeaderContext.Provider>
  );
}
async function open() {
  store.clear();
  const view = render(<Harness />);
  await screen.findByText("Power bill");
  await screen.findByRole("button", { name: "Collapse Home" });
  return view;
}
const setup = async () => {
  await open();
  return userEvent.setup();
};
const headerRow = (key: string) => document.querySelector<HTMLElement>(`.ag-row[row-id="header:place:${key}"]`)!;
const order = () =>
  [...document.querySelectorAll(".ag-row")]
    .sort((a, b) => Number(a.getAttribute("row-index")) - Number(b.getAttribute("row-index")))
    .map((row) => row.getAttribute("row-id")!.replace("header:place:", "# "));

it("tells assistive technology the level and the state of each folder", async () => {
  const user = await setup();
  expect(headerRow("home")).toHaveAttribute("aria-level", "1");
  expect(headerRow("utilities")).toHaveAttribute("aria-level", "2");
  expect(headerRow("home")).toHaveAttribute("aria-expanded", "true");
  await user.click(screen.getByRole("button", { name: "Collapse Home" }));
  await waitFor(() => expect(headerRow("home")).toHaveAttribute("aria-expanded", "false"));
});

it("stays a treegrid when the columns change, and is a grid again without nesting", async () => {
  const { rerender } = await open();
  const root = screen.getByRole("treegrid");
  const written: (string | null)[] = [];
  const setAttribute = root.setAttribute.bind(root);
  vi.spyOn(root, "setAttribute").mockImplementation((name, value) => {
    if (name === "role") written.push(value);
    setAttribute(name, value);
  });
  rerender(<Harness columns={[...COLUMNS, { field: "place" }]} />);
  // With the one of the checkboxes.
  await waitFor(() => expect(root).toHaveAttribute("aria-colcount", "3"));
  // The grid has put its own there, or this test would show nothing.
  expect(written).toContain("grid");
  await waitFor(() => expect(root).toHaveAttribute("role", "treegrid"));

  rerender(<Harness axis={FLAT_AXIS} />);
  await waitFor(() => expect(root).toHaveAttribute("role", "grid"));
  await waitFor(() => expect(root).toHaveAttribute("aria-colcount", "2"));
  rerender(<Harness axis={FLAT_AXIS} columns={[...COLUMNS, { field: "place" }]} />);
  await waitFor(() => expect(root).toHaveAttribute("aria-colcount", "3"));
  expect(root).toHaveAttribute("role", "grid");
});

it("collapses with the left arrow and expands with the right one", async () => {
  const user = await setup();
  act(() => headerRow("home").focus());
  await user.keyboard("{ArrowRight}");
  expect(order()).toHaveLength(7);
  await user.keyboard("{ArrowLeft}");
  await waitFor(() => expect(order()).toEqual(["# finance", "# bank", "bank:3", "# home"]));
  await user.keyboard("{ArrowLeft}");
  expect(order()).toHaveLength(4);
  await user.keyboard("{ArrowRight}");
  await waitFor(() => expect(order().slice(3)).toEqual(["# home", "home:1", "# utilities", "utilities:2"]));
});

it("collapses and expands every level at once", async () => {
  const user = await setup();
  await user.click(screen.getByText("collapse all"));
  await waitFor(() => expect(order()).toEqual(["# finance", "# home"]));
  await user.click(await screen.findByRole("button", { name: "Expand Home" }));
  await waitFor(() => expect(order()).toEqual(["# finance", "# home", "home:1", "# utilities"]));
  await user.click(screen.getByText("expand all"));
  await waitFor(() => expect(order()).toHaveLength(7));
});

it("selects everything below a folder, also while it is collapsed", async () => {
  const user = await setup();
  await user.click(screen.getByRole("button", { name: "Collapse Home" }));
  await user.click(await screen.findByRole("checkbox", { name: "Select all in Home" }));
  expect([...store.get()].sort()).toEqual([1, 2]);
  await user.click(await screen.findByRole("button", { name: "Expand Home" }));
  expect(await screen.findByRole("checkbox", { name: "Select all in Home/Utilities" })).toBeChecked();
});

it("names the folders above the one whose bar is pinned", () => {
  const info: GroupInfo = {
    axis: "place",
    key: "receipts",
    label: "Receipts",
    count: 2,
    selectableIds: [],
    collapsed: false,
    index: 3,
    folder: true,
    ancestors: [{ key: "work", label: "Work" }, { key: "travel", label: "Travel" }],
  };
  const { container, rerender } = render(<GroupHeader info={info} pinned breadcrumb />);
  // The dots stand for "Work" on a phone; which of the two shows is up to the style sheet.
  expect(container).toHaveTextContent("…Work›Travel›Receipts2");
  rerender(<GroupHeader info={info} pinned />);
  expect(container).toHaveTextContent(/^Receipts2$/);
});
