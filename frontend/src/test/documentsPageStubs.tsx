import { useEffect, useLayoutEffect, useMemo, useRef, type ComponentType, type MouseEvent, type ReactNode } from "react";
import type { DocumentRow } from "@/types";

/**
 * What the tests of the documents page put in the place of the grid and of the file preview. Each of
 * their files says so itself, since a mock counts for the file it is written in:
 *
 *   vi.mock("@/components/filePreview/FilePreview", async () => ({
 *     default: (await import("@/test/documentsPageStubs")).FilePreviewStub,
 *   }));
 *   vi.mock("ag-grid-react", async () => ({ AgGridReact: (await import("@/test/documentsPageStubs")).GridStub }));
 *
 * Nothing here may import the page: the page imports the grid, and so this file.
 */

/** The kind of the file and its address, as text. */
export const FilePreviewStub = ({ url, kind }: { url: string; kind: string }) => <p>{`${kind} ${url}`}</p>;

interface StubColumn {
  colId: string;
  hide?: boolean;
  sort?: string | null;
  headerName?: string;
  cellRenderer?: ComponentType<{ data: DocumentRow; value: unknown; valueFormatted: string }>;
  valueFormatter?: (params: { value: unknown }) => string;
  field: keyof DocumentRow;
  sortable?: boolean;
  comparator?: (a: unknown, b: unknown) => number;
}
interface StubProps {
  rowData: (DocumentRow & { __group?: unknown; __rowId?: string })[];
  columnDefs: StubColumn[];
  rowSelection?: { checkboxes: boolean; isRowSelectable: (node: { data: DocumentRow }) => boolean };
  fullWidthCellRenderer: ComponentType<{ data: unknown }>;
  onCellClicked: (event: unknown) => void;
  onCellDoubleClicked: (event: unknown) => void;
  onCellKeyDown: (event: unknown) => void;
  onGridReady: (event: unknown) => void;
  onViewportChanged: (event: unknown) => void;
}

/** What a test sets and reads about the stub. A test that changes `withApi` puts it back. */
export const grid = {
  /** Whether the grid has an api, which only the neighbours of the previewed document need. */
  withApi: false,
  /** The columns the grid was given last. */
  columns: [] as StubColumn[],
};

/** What the page asks the grid about the rows it was given. */
function useStubApi({ rowData, onGridReady }: StubProps) {
  const rows = useRef(rowData);
  const listeners = useRef(new Set<() => void>());
  const api = useMemo(() => {
    const nodeAt = (rowIndex: number) =>
      rows.current[rowIndex] && { data: rows.current[rowIndex], rowIndex, isSelected: () => false };
    return {
      isDestroyed: () => false,
      addEventListener: (type: string, listener: () => void) =>
        type === "modelUpdated" && listeners.current.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.current.delete(listener),
      getDisplayedRowCount: () => rows.current.length,
      getLastDisplayedRowIndex: () => -1,
      getDisplayedRowAtIndex: nodeAt,
      getRowNode: (id: string) => nodeAt(rows.current.findIndex((r) => (r.__rowId ?? String(r.id)) === id)),
      getVerticalPixelRange: () => ({ top: 0, bottom: 0 }),
      forEachNode: () => {},
      ensureIndexVisible: () => {},
      resetRowHeights: () => {},
      refreshClientSideRowModel: () => {},
    };
  }, []);
  useEffect(() => {
    if (grid.withApi) onGridReady({ api });
  }, [api, onGridReady]);
  useEffect(() => {
    rows.current = rowData;
    listeners.current.forEach((listener) => listener());
  }, [rowData]);
}

const atTheEnd = (count: number) => ({
  getLastDisplayedRowIndex: () => count - 1,
  getDisplayedRowCount: () => count,
});

/**
 * The grid as a plain list. The real one needs a layout, which jsdom has not;
 * `useRowGrouping.test.tsx` runs it.
 */
export function GridStub(props: StubProps): ReactNode {
  useStubApi(props);
  const { rowData, columnDefs, rowSelection, fullWidthCellRenderer: Header } = props;
  // Together with the rows: a test that has found one would otherwise read the columns of the page before.
  useLayoutEffect(() => {
    grid.columns = columnDefs;
  }, [columnDefs]);
  const columns = columnDefs.filter((c) => !c.hide);
  const sorted = columnDefs.find((c) => c.sort);
  const event = (colId: string, data: DocumentRow, mouse?: MouseEvent) => ({
    column: { getColId: () => colId },
    data,
    event: mouse?.nativeEvent,
    node: { selectable: true, isSelected: () => false },
  });
  /** The keys of the real grid move its own focus; here one button per row does. */
  const press = (key: string, index: number) =>
    props.onCellKeyDown({
      api: {
        getFocusedCell: () => ({ rowIndex: index }),
        getDisplayedRowAtIndex: (i: number) => ({ data: rowData[i] }),
      },
      data: rowData[index],
      event: new KeyboardEvent("keydown", { key }),
    });
  return (
    <div data-testid="grid" data-sort={sorted ? `${sorted.colId} ${sorted.sort}` : ""}>
      <button onClick={() => props.onViewportChanged({ api: atTheEnd(rowData.length) })}>scroll to the end</button>
      <p data-testid="headings">{columns.map((c) => c.headerName).join("|")}</p>
      {rowData.map((data, index) => (
        <div key={data.__rowId ?? data.id} data-testid={data.__group ? "group" : "row"}>
          {data.__group ? (
            <Header data={data} />
          ) : (
            <>
              {rowSelection?.checkboxes && rowSelection.isRowSelectable({ data }) && (
                <button onClick={() => props.onCellClicked(event("ag-Grid-SelectionColumn", data))}>tick {data.id}</button>
              )}
              <button onClick={() => press("ArrowDown", index)}>arrow to {data.id}</button>
              <button onClick={() => press("Enter", index)}>enter on {data.id}</button>
              {columns.map(({ colId, field, cellRenderer: Cell, valueFormatter }) => {
                const value = data[field];
                const text = valueFormatter?.({ value }) ?? "";
                return (
                  <div
                    key={colId}
                    onClick={(mouse) => props.onCellClicked(event(colId, data, mouse))}
                    onDoubleClick={(mouse) => props.onCellDoubleClicked(event(colId, data, mouse))}
                  >
                    {Cell ? <Cell data={data} value={value} valueFormatted={text} /> : text}
                  </div>
                );
              })}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
