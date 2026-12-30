import { act, fireEvent, screen } from "@testing-library/react";
import type { ColDef, ICellRendererParams } from "ag-grid-community";
import { useState } from "react";
import { useRowGrouping } from "@/components/grid/useRowGrouping";
import { usePrefs } from "@/hooks/usePrefs";
import { setHover } from "@/test/matchMedia";
import { renderWithProviders } from "@/test/render";
import type { DocumentRow } from "@/types";
import { TitleCell } from "./cells";
import DocumentGrid from "./DocumentGrid";
import { INBOX_COLUMN } from "./inbox";
import { DEFAULT_PREFS, validatePrefs, type ColumnId, type DocumentPrefs } from "./prefs";
import { PreviewContext } from "./previewContext";
import { makeRow, REFERENCE } from "./testRows";
import { placeFor } from "./useThumbnailPreview";

/** What the grid does with its columns and its mouse; the real one is in the browser tests. */
vi.mock("ag-grid-react", () => ({ AgGridReact: GridStub }));

interface StubProps {
  rowData: DocumentRow[];
  columnDefs: (ColDef & { colId: ColumnId })[];
  defaultColDef: ColDef;
  onGridReady: (event: unknown) => void;
  onCellMouseOver: (event: unknown) => void;
  onCellMouseOut: (event: unknown) => void;
  onColumnResized: (event: unknown) => void;
  onViewportChanged: (event: unknown) => void;
  onBodyScrollEnd: (event: unknown) => void;
}
let grid: StubProps;
let titleWidth: number;
/** The last row the grid has drawn. */
let lastRow = -1;
const api = {
  isDestroyed: () => false,
  refreshClientSideRowModel: () => {},
  getLastDisplayedRowIndex: () => lastRow,
  getDisplayedRowCount: () => 500,
  getColumn: () => ({ getActualWidth: () => titleWidth }),
};

function GridStub(props: StubProps) {
  grid = props;
  return (
    <div className="ag-center-cols-viewport">
      {props.columnDefs.map(({ colId }) => (
        <div key={colId} className="ag-header-cell" col-id={colId}>
          <div data-testid={`edge ${colId}`} className="ag-header-cell-resize" />
        </div>
      ))}
      {props.rowData.map((data) => (
        <div key={data.id} className="ag-row">
          <div
            data-testid={`cell ${data.id}`}
            onMouseEnter={({ nativeEvent }) =>
              props.onCellMouseOver({ column: { getColId: () => "title" }, data, event: nativeEvent })
            }
            onMouseLeave={props.onCellMouseOut}
          >
            <TitleCell {...({ data } as ICellRendererParams<DocumentRow>)} />
          </div>
        </div>
      ))}
    </div>
  );
}

const ROWS = [makeRow(1), makeRow(2)];
const NONE: ReadonlySet<string> = new Set();
let setPrefs: (patch: Partial<DocumentPrefs>) => void;

interface PageProps {
  phone?: boolean;
  inboxColumn?: boolean;
  onNearEnd?: () => void;
}

let setRows: (rows: DocumentRow[]) => void;

function Page({ phone = false, inboxColumn = false, onNearEnd }: PageProps) {
  const [prefs, update] = usePrefs("documents", DEFAULT_PREFS, validatePrefs);
  const [shownId, setShownId] = useState<number | null>(null);
  const [rows, updateRows] = useState(ROWS);
  setPrefs = update;
  setRows = updateRows;
  const grouping = useRowGrouping<DocumentRow>({
    rows,
    axis: null,
    collapsed: NONE,
    onCollapsedChange: () => {},
    selection: null,
    headerHeight: 40,
    rowHeight: 44,
    onActivate: () => {},
  });
  return (
    <PreviewContext.Provider value={{ shownId, toggle: ({ id }) => setShownId(shownId === id ? null : id) }}>
      <DocumentGrid
        grouping={grouping}
        phone={phone}
        sort={null}
        onSortChange={() => {}}
        serverSorted={onNearEnd !== undefined}
        inboxColumn={inboxColumn}
        onNearEnd={onNearEnd}
        prefs={prefs}
        onPrefsChange={update}
        scrollKey=""
        paddingBottom={0}
        onWidthChange={() => {}}
      />
    </PreviewContext.Provider>
  );
}

describe("the thumbnail", () => {
  beforeEach(() => {
    setHover(true);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const setup = () => renderWithProviders(<Page />, { reference: REFERENCE });
  const eye = (id: number) => screen.getAllByRole("button", { name: "Preview" })[id - 1];
  const title = (id: number) => screen.getByText(`Document ${id}`);
  /** As a browser reports a mouse that goes from one to the other. */
  const go = (from: Element | null, to: Element | null) => {
    if (from) fireEvent.mouseOut(from, { relatedTarget: to });
    if (to) fireEvent.mouseOver(to, { relatedTarget: from });
  };
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const shown = () => screen.queryByTestId("thumbnail-preview")?.querySelector("img")?.getAttribute("src");

  it("comes from the eye, and without the tooltip of the eye", async () => {
    setup();
    go(null, eye(1));
    await wait(400);
    expect(shown()).toBeUndefined();
    await wait(100);
    expect(shown()).toMatch(/\/documents\/1\/thumb$/);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("is the one of the version that the document has", async () => {
    setup();
    act(() => setRows([makeRow(1, { file_version: 8 }), makeRow(2)]));
    go(null, eye(1));
    await wait(500);
    expect(shown()).toBe("/api/v1/documents/1/thumb?v=8");
  });

  it("does not wait again between the eye and the title of a row, but in another row", async () => {
    setup();
    go(null, eye(1));
    await wait(300);
    go(eye(1), title(1));
    await wait(200);
    expect(shown()).toMatch(/\/1\/thumb$/);
    go(title(1), eye(1));
    expect(shown()).toMatch(/\/1\/thumb$/);
    go(eye(1), eye(2));
    await wait(300);
    expect(shown()).toBeUndefined();
    await wait(200);
    expect(shown()).toMatch(/\/2\/thumb$/);
  });

  it("stays away after a click on the eye, until the mouse has left the cell", async () => {
    setup();
    go(null, eye(1));
    await wait(500);
    fireEvent.click(eye(1));
    expect(shown()).toBeUndefined();
    await wait(1000);
    expect(shown()).toBeUndefined();
    // Closed again with the mouse still there.
    fireEvent.click(eye(1));
    go(eye(1), title(1));
    await wait(1000);
    expect(shown()).toBeUndefined();
    go(title(1), null);
    go(null, eye(1));
    await wait(500);
    expect(shown()).toMatch(/\/1\/thumb$/);
  });

  it("does not come when the grid reports the mouse after the click that followed", async () => {
    setup();
    const event = new MouseEvent("mouseover");
    await wait(10);
    fireEvent.click(eye(1));
    fireEvent.click(eye(1));
    act(() => grid.onCellMouseOver({ column: { getColId: () => "title" }, data: ROWS[0], event }));
    await wait(1000);
    expect(shown()).toBeUndefined();
  });

  it("goes below the row from the eye, and beside the mouse from the title", () => {
    setup();
    const rect = (x: number, y: number, width: number, height: number) => () => new DOMRect(x, y, width, height);
    eye(1).getBoundingClientRect = rect(100, 208, 28, 28);
    eye(1).closest(".ag-row")!.getBoundingClientRect = rect(0, 200, 1000, 44);
    const at = (target: Element) => {
      const { rect: r, below } = placeFor({ target, clientX: 110, clientY: 215 });
      return [r.left, r.top, r.bottom, below];
    };
    expect(at(eye(1).querySelector("svg") ?? eye(1))).toEqual([100, 200, 244, true]);
    expect(at(title(1))).toEqual([110, 215, 215, false]);
  });
});

describe("widths", () => {
  let room: number;
  beforeEach(() => {
    room = 1500;
    titleWidth = 646;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => room);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const setup = () => {
    const view = renderWithProviders(<Page />, { reference: REFERENCE });
    act(() => grid.onGridReady({ api }));
    return view;
  };
  const column = (id: ColumnId) => grid.columnDefs.find(({ colId }) => colId === id)!;
  const resize = (id: ColumnId, width: number, more = {}) => {
    const col = { getColId: () => id, getActualWidth: () => width };
    act(() =>
      grid.onColumnResized({ api, finished: true, source: "uiColumnResized", columns: [col], flexColumns: [], ...more }),
    );
  };

  it("are remembered for every column, and all forgotten by a reset", () => {
    const { unmount } = setup();
    expect(column("title").flex).toBe(1);
    expect(grid.columnDefs.filter(({ resizable }) => resizable === false)).toEqual([]);
    for (const { colId } of grid.columnDefs) resize(colId, 150);
    unmount();
    setup();
    expect(grid.columnDefs.filter(({ width, flex }) => width !== 150 || flex)).toEqual([]);
    act(() => setPrefs({ columnWidths: {} }));
    expect(column("file_type").width).toBe(44);
    expect(column("title").flex).toBe(1);
  });

  it("leave the title its 260 px while another edge is pulled, and 120 px while its own is", () => {
    setup();
    expect(column("title")).toMatchObject({ flex: 1, minWidth: 260 });
    fireEvent.pointerDown(screen.getByTestId("edge title"));
    expect(column("title")).toMatchObject({ flex: 1, minWidth: 120 });
    // Letting go comes before the grid says so. With 260 px again, the title would jump.
    fireEvent.pointerUp(screen.getByTestId("edge title"));
    expect(column("title").minWidth).toBe(120);
    fireEvent.pointerDown(screen.getByTestId("edge file_type"));
    expect(column("title")).toMatchObject({ flex: 1, minWidth: 260 });
  });

  it("are never stored wider than what is read again", () => {
    const { unmount } = setup();
    resize("title", 2345.6);
    unmount();
    setup();
    expect(column("title")).toMatchObject({ width: 2000, flex: null });
  });

  it("are the user's for the columns of documents only, not for the one of the inbox", () => {
    renderWithProviders(<Page inboxColumn />, { reference: REFERENCE });
    act(() => grid.onGridReady({ api }));
    expect(grid.columnDefs.at(-1)!.colId).toBe(INBOX_COLUMN);
    resize("tags", 150);
    resize(INBOX_COLUMN as ColumnId, 150);
    expect(JSON.parse(localStorage.getItem("simplepaperless.documents")!).columnWidths).toEqual({ tags: 150 });
    // A header dragged onto that column would be pinned beside it, for as long as the page is open.
    expect(grid.defaultColDef.lockPinned).toBe(true);
  });

  it("leave the title as it is when another column is let go, until something else changes", () => {
    setup();
    resize("correspondent", 204);
    // Stretching again at once would pull the edge away from the mouse.
    expect(column("title")).toMatchObject({ width: 646, flex: null });
    resize("tags", 100);
    expect(column("title")).toMatchObject({ width: 646, flex: null });
    act(() => setPrefs({ hiddenColumns: [...DEFAULT_PREFS.hiddenColumns, "added"] }));
    expect(column("title").flex).toBe(1);
    resize("tags", 120);
    expect(column("title").flex).toBeNull();
    act(() => setPrefs({ columnWidths: {} }));
    expect(column("title").flex).toBe(1);
  });
});

describe.each([{ phone: false }, { phone: true }])("the end of the list (phone: $phone)", ({ phone }) => {
  const FAR = 300;
  const NEAR = 450;
  beforeEach(() => {
    lastRow = FAR;
  });
  const setup = (onNearEnd?: () => void) => {
    const view = renderWithProviders(<Page phone={phone} onNearEnd={onNearEnd} />, { reference: REFERENCE });
    act(() => grid.onGridReady({ api }));
    return view;
  };

  it("is reported when scrolling comes near it, and not before", () => {
    const onNearEnd = vi.fn();
    setup(onNearEnd);
    for (const report of ["onViewportChanged", "onBodyScrollEnd"] as const) {
      lastRow = FAR;
      act(() => grid[report]({ api }));
      expect(onNearEnd).not.toHaveBeenCalled();
      lastRow = NEAR;
      act(() => grid[report]({ api }));
      expect(onNearEnd).toHaveBeenCalledOnce();
      onNearEnd.mockClear();
    }
  });

  it("is reported without scrolling, and again when new rows do not fill the screen either", () => {
    const onNearEnd = vi.fn();
    lastRow = NEAR;
    setup(onNearEnd);
    expect(onNearEnd).toHaveBeenCalledOnce();
    act(() => setRows([...ROWS, makeRow(3)]));
    expect(onNearEnd).toHaveBeenCalledTimes(2);
  });

  it("means nothing to a list that comes by itself", () => {
    lastRow = NEAR;
    setup();
    expect(() => act(() => grid.onViewportChanged({ api }))).not.toThrow();
  });
});
