import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ColDef, GridApi, IsFullWidthRowParams } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useCallback, useMemo, useRef, useState } from "react";
import "@/lib/agGridSetup";
import { Providers, makeReferenceData } from "@/test/render";
import type { GroupedRow, GroupInfo } from "@/components/grid/rowGrouping";
import type { DocumentRow } from "@/types";
import { InboxCell } from "./cells";
import { canLeaveInbox, INBOX_COLUMN } from "./inbox";
import { RowActionsContext } from "./rowActionsContext";
import { makeRow, REFERENCE } from "./testRows";
import { keyBelongsToButton } from "./useColumns";
import { useInboxColumnFocus } from "./useInboxColumnFocus";

/** The real grid, laid out by hand: jsdom gives nothing a size. */

const INBOX = 1;
const COLUMNS: ColDef<DocumentRow>[] = [
  { colId: "title", field: "title" },
  { colId: INBOX_COLUMN, pinned: "right", cellRenderer: InboxCell, suppressKeyboardEvent: keyBelongsToButton },
];
const isHeader = ({ rowNode }: IsFullWidthRowParams) => !!rowNode.data?.__group;
const Header = () => "Header";
const NOTHING: ReadonlySet<number> = new Set();
const referenceData = makeReferenceData(REFERENCE);

let grid: GridApi;
type Rows = GroupedRow<DocumentRow>[];
let setRows: (change: (rows: Rows) => Rows) => void;
let forget: (id: number) => void;
const pressed = vi.fn();

function List() {
  const [rows, update] = useState<GroupedRow<DocumentRow>[]>(() => [1, 2, 3, 4].map((id) => makeRow(id, { tags: [INBOX] })));
  const [api, setApi] = useState<GridApi | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const hasButton = useCallback((row: DocumentRow) => canLeaveInbox(row, [INBOX]), []);
  const { notePress, forgetPress, onButtonGone } = useInboxColumnFocus(api, list, hasButton);
  setRows = update;
  forget = forgetPress;
  const actions = useMemo(
    () => ({
      removeFromInbox: (row: DocumentRow, byKeyboard: boolean) => {
        pressed(row.id);
        notePress(row, byKeyboard);
      },
      pending: NOTHING,
      onButtonGone,
    }),
    [notePress, onButtonGone],
  );
  return (
    <RowActionsContext.Provider value={actions}>
      <input aria-label="elsewhere" />
      <div ref={list} tabIndex={-1} data-testid="list">
        {rows.length > 0 && (
          <AgGridReact<DocumentRow>
            rowData={rows}
            columnDefs={COLUMNS}
            getRowId={({ data }) => String(data.id)}
            isFullWidthRow={isHeader}
            fullWidthCellRenderer={Header}
            onGridReady={({ api }) => {
              grid = api;
              setApi(api);
            }}
            domLayout="print"
            ensureDomOrder
            suppressColumnVirtualisation
          />
        )}
      </div>
    </RowActionsContext.Provider>
  );
}

const check = (id: number) =>
  document.querySelector<HTMLElement>(`[row-id="${id}"] [col-id="${INBOX_COLUMN}"] button`)!;
const leave = (...ids: number[]) => act(async () => setRows((rows) => rows.filter(({ id }) => !ids.includes(id))));

async function setup() {
  pressed.mockClear();
  render(
    <Providers referenceData={referenceData}>
      <List />
    </Providers>,
  );
  await waitFor(() => expect(check(4)).toBeInTheDocument());
  return userEvent.setup();
}

it("lets Enter go through the inbox, down and then up", async () => {
  const user = await setup();
  act(() => check(2).focus());
  for (const [id, next] of [[2, 3], [3, 4], [4, 1]]) {
    await user.keyboard("{Enter}");
    expect(pressed).toHaveBeenLastCalledWith(id);
    await leave(id);
    await waitFor(() => expect(check(next)).toHaveFocus());
  }
  await user.keyboard("{Enter}");
  await leave(1);
  // Nothing is left to press, but the keyboard is still at the list.
  await waitFor(() => expect(screen.getByTestId("list")).toHaveFocus());
});

it("does not let the grid take the focus to the cell it knew of last", async () => {
  const user = await setup();
  act(() => grid.setFocusedCell(0, "title"));
  // As a screen reader does, without the grid's knowledge.
  act(() => check(2).focus());
  await user.keyboard("{Enter}");
  expect(check(2)).toHaveFocus();
  await leave(2);
  await waitFor(() => expect(check(3)).toHaveFocus());
});

it("goes on past the header of a group, which the grid takes for the next place", async () => {
  const user = await setup();
  const header = { ...makeRow(9), __group: {} as GroupInfo };
  await act(async () => setRows(([first, second, ...rest]) => [first, second, header, ...rest]));
  act(() => check(2).focus());
  await user.keyboard("{Enter}");
  await leave(2);
  await waitFor(() => expect(check(3)).toHaveFocus());
});

it("goes on when the row stays and only its check goes, past rows without one", async () => {
  const user = await setup();
  await act(async () => setRows((rows) => rows.map((row) => (row.id === 3 ? { ...row, tags: [] } : row))));
  act(() => check(2).focus());
  await user.keyboard("{Enter}");
  await act(async () => setRows((rows) => rows.map((row) => (row.id === 2 ? { ...row, tags: [] } : row))));
  await waitFor(() => expect(check(4)).toHaveFocus());
});

it("takes the first of the list when the rows beside it went too", async () => {
  const user = await setup();
  act(() => check(3).focus());
  await user.keyboard("{Enter}");
  await leave(2, 3, 4);
  await waitFor(() => expect(check(1)).toHaveFocus());
});

it("goes on after a click with the mouse as well", async () => {
  const user = await setup();
  await user.click(check(2));
  await leave(2);
  await waitFor(() => expect(check(3)).toHaveFocus());
});

it("leaves the focus where the user has put it meanwhile", async () => {
  const user = await setup();
  await user.click(check(2));
  await user.click(screen.getByLabelText("elsewhere"));
  await leave(2);
  expect(screen.getByLabelText("elsewhere")).toHaveFocus();
});

it("does nothing for a row that leaves later, after its change has failed", async () => {
  const user = await setup();
  await user.click(check(2));
  act(() => {
    forget(2);
    check(2).blur();
  });
  await leave(2);
  expect(document.body).toHaveFocus();
});
