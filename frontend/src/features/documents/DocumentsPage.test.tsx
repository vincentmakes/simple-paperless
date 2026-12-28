import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useMemo, useRef, type ComponentType, type MouseEvent, type ReactNode } from "react";
import { api, ApiError } from "@/api/client";
import { UploadProvider } from "@/features/upload/UploadProvider";
import { appEvents } from "@/lib/appEvents";
import { ALL_PERMISSIONS, NESTED_TAGS, READ_ONLY } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import type { DocumentRow } from "@/types";
import DocumentsPage from "./DocumentsPage";
import { makePage, makeRow, REFERENCE } from "./testRows";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

vi.mock("@/components/filePreview/FilePreview", () => ({
  default: ({ url, kind }: { url: string; kind: string }) => <p>{`${kind} ${url}`}</p>,
}));

/**
 * The grid as a plain list. The real one needs a layout, which jsdom has not;
 * `useRowGrouping.test.tsx` runs it.
 */
vi.mock("ag-grid-react", () => ({ AgGridReact: GridStub }));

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

/** Whether the grid has an api, which only the neighbours of the previewed document need. */
let withApi = false;

/** The columns the grid was given last. */
let gridColumns: StubColumn[] = [];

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
      refreshClientSideRowModel: () => {},
    };
  }, []);
  useEffect(() => {
    if (withApi) onGridReady({ api });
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

function GridStub(props: StubProps): ReactNode {
  useStubApi(props);
  const { rowData, columnDefs, rowSelection, fullWidthCellRenderer: Header } = props;
  useEffect(() => {
    gridColumns = columnDefs;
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

const ROWS = [
  makeRow(1, { title: "Water bill", tags: [1, 3], correspondent: 4, document_type: 6 }),
  makeRow(2, { title: "Tax letter", tags: [2], created: "2025-03-01" }),
  makeRow(3, { title: "Old scan", created: "2024-03-01", user_can_change: false }),
];

/** `/documents/<id>` */
const rowAt = (path: string) => ROWS.find(({ id }) => path === `/documents/${id}`);

const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const lastListCall = () =>
  get.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/documents?")).at(-1);

beforeEach(() => {
  // One of the rows for the preview, which reads its document; the page for all else.
  get.mockReset().mockImplementation(async (path) => rowAt(path) ?? makePage(ROWS));
  post.mockReset().mockResolvedValue({ task_id: null });
});

/** Saved views have a test of their own, `views/savedViews.test.tsx`; here nobody may see any. */
const setup = ({ bootstrap, ...options }: RenderOptions = {}) =>
  renderWithProviders(
    <UploadProvider>
      <DocumentsPage />
    </UploadProvider>,
    {
      route: "/documents",
      reference: REFERENCE,
      ...options,
      bootstrap: {
        ...bootstrap,
        permissions: (bootstrap?.permissions ?? ALL_PERMISSIONS).filter((p) => !p.endsWith("_savedview")),
      },
    },
  );
/** With a limit of three, a list of more documents is loaded while scrolling. */
const UP_TO_3: RenderOptions = { bootstrap: { limits: { max_upload_mb: 1, max_documents: 3 } } };
const store = (prefs: object) => localStorage.setItem("simplepaperless.documents", JSON.stringify(prefs));
const rowTexts = () => screen.getAllByTestId("row").map((row) => row.textContent);

describe("the list", () => {
  it("shows the documents, newest first, and how many there are", async () => {
    setup();
    expect(await screen.findByText("Water bill")).toBeInTheDocument();
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "created desc");
    expect(screen.getByText("3 documents")).toBeInTheDocument();
    expect(screen.getByTestId("headings")).toHaveTextContent(
      "File type|Title|Correspondent|Type|Tags|Created|Added|ASN|Pages",
    );
    expect(rowTexts()[0]).toContain("Aqua Water");
  });

  it("opens the document that is clicked and keeps the filters", async () => {
    const { user, router } = setup({ route: "/documents?tags_any=2" });
    await user.click(await screen.findByText("Tax letter"));
    expect(router.state.location).toMatchObject({ pathname: "/documents/2", search: "?tags_any=2" });
  });

  it("asks for what the address says, in the gateway's words", async () => {
    setup({ route: "/documents?tags_any=2,x&created_from=2025-01-01&bogus=1" });
    await screen.findByText("Water bill");
    expect(lastListCall()).toBe(
      "/documents?tags_any=2&created_from=2025-01-01&ordering=-created&page=1&page_size=500",
    );
  });

  it("hides and brings back a column", async () => {
    const { user } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("tab", { name: "Columns" }));
    await user.click(await screen.findByRole("checkbox", { name: "ASN" }));
    await waitFor(() => expect(screen.getByTestId("headings")).not.toHaveTextContent("ASN"));
    expect(screen.getByRole("tab", { name: "Columns, changed" })).toBeInTheDocument();
    // It is what a row is known by.
    expect(screen.getByRole("checkbox", { name: "Title" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Reset columns" }));
    await waitFor(() => expect(screen.getByTestId("headings")).toHaveTextContent("ASN"));
    expect(screen.getByRole("button", { name: "Reset columns" })).toBeDisabled();
  });

  it("remembers the tab of the sidebar", async () => {
    const { user, unmount } = setup();
    await user.click(await screen.findByRole("tab", { name: "Columns" }));
    unmount();
    setup();
    expect(await screen.findByRole("tab", { name: "Columns" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "Views" })).not.toBeInTheDocument();
    await screen.findByText("Water bill");
  });
});

describe("grouping", () => {
  it("shows a document under each of its tags, and remembers the choice", async () => {
    const { user, unmount } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "Group by" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Tags" }));
    await waitFor(() => expect(screen.getAllByTestId("group")).toHaveLength(4));
    expect(screen.getAllByTestId("group").map((g) => g.textContent)).toEqual([
      "No tags1",
      "Inbox1",
      "Bank1",
      "Home1",
    ]);
    expect(rowTexts().filter((text) => text?.includes("Water bill"))).toHaveLength(2);
    unmount();
    setup();
    expect(await screen.findByRole("button", { name: "Group by: Tags" })).toBeInTheDocument();
  });

  it("collapses groups and opens them all again", async () => {
    localStorage.setItem("simplepaperless.documents", JSON.stringify({ groupBy: "year" }));
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Collapse 2025" }));
    await waitFor(() => expect(screen.queryByText("Tax letter")).not.toBeInTheDocument());
    expect(screen.getAllByTestId("group").map((g) => g.textContent)).toEqual(["20261", "20251", "20241"]);
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    expect(await screen.findByText("Tax letter")).toBeInTheDocument();
  });
});

describe("search", () => {
  it("asks the server once the typing pauses, and sorts by relevance", async () => {
    const { user, router } = setup();
    await screen.findByText("Water bill");
    get.mockResolvedValue(makePage([ROWS[1], ROWS[0]]));
    await user.type(screen.getByRole("textbox", { name: "Search documents" }), "tax");
    expect(await screen.findByText("2 documents")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?query=tax");
    expect(lastListCall()).toBe("/documents?query=tax&page=1&page_size=500");
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "");
    expect(screen.getByText(/Sorted by relevance/)).toBeInTheDocument();
  });

  it("keeps a filter set while the typing pauses", async () => {
    const { user, router } = setup();
    await screen.findByText("Water bill");
    await user.type(screen.getByRole("textbox", { name: "Search documents" }), "tax");
    await user.click(screen.getByRole("checkbox", { name: /^Bank/ }));
    await waitFor(() => expect(router.state.location.search).toBe("?query=tax&tags_any=2"));
  });

  it("is focused by the slash key", async () => {
    const { user } = setup();
    await screen.findByText("Water bill");
    await user.keyboard("/");
    expect(screen.getByRole("textbox", { name: "Search documents" })).toHaveFocus();
  });
});

describe("empty and broken", () => {
  it("offers to clear filters that match nothing", async () => {
    get.mockResolvedValue(makePage([]));
    const { user, router } = setup({ route: "/documents?query=nope&tags_any=2" });
    await screen.findByText("No documents match");
    await user.click(screen.getByRole("button", { name: "Clear search and filters" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });

  it("invites to upload into an empty archive, if one may", async () => {
    get.mockResolvedValue(makePage([]));
    const { unmount } = setup();
    expect(await screen.findByText("Your archive is empty")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload documents" })).toBeInTheDocument();
    unmount();
    setup({ bootstrap: { permissions: READ_ONLY } });
    expect(await screen.findByText("Your archive is empty")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload documents" })).not.toBeInTheDocument();
  });

  it("shows what went wrong and tries again", async () => {
    get.mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"));
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Water bill")).toBeInTheDocument();
  });

  it("keeps the rows of a list that broke off, and says it is not complete", async () => {
    get
      .mockResolvedValueOnce(makePage(ROWS, { count: 900, has_next: true }))
      .mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"));
    setup();
    expect(await screen.findByText(/The list is not complete/)).toBeInTheDocument();
    expect(screen.getByText("Loaded 3 of 900")).toBeInTheDocument();
    expect(screen.getByText("Water bill")).toBeInTheDocument();
  });

  it("says when there are more documents than it groups", async () => {
    store({ groupBy: "year" });
    get.mockResolvedValue(makePage(ROWS, { count: 9000, has_next: true }));
    const { user } = setup(UP_TO_3);
    expect(await screen.findByText(/Only the first 3 documents are grouped/)).toBeInTheDocument();
    expect(screen.getByText("Loaded 3 of 9,000")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByText(/Only the first/)).not.toBeInTheDocument());
  });
});

it("updates a document that was edited elsewhere, without reloading the list", async () => {
  const { referenceData } = setup();
  await screen.findByText("Water bill");
  const before = get.mock.calls.length;
  get.mockResolvedValue({ ...ROWS[0], title: "Gas bill", content: "", notes: [] });
  act(() => appEvents.emit("documentsChanged", { ids: [1] }));
  expect(await screen.findByText("Gas bill")).toBeInTheDocument();
  expect(get.mock.calls.slice(before).map(([path]) => path)).toEqual(["/documents/1"]);
  expect(referenceData.refresh).toHaveBeenCalled();
});

it("takes a deleted document off the list without asking for it", async () => {
  setup();
  await screen.findByText("Water bill");
  const before = get.mock.calls.length;
  act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
  await waitFor(() => expect(screen.queryByText("Water bill")).not.toBeInTheDocument());
  expect(screen.getByText("Tax letter")).toBeInTheDocument();
  expect(get.mock.calls).toHaveLength(before);
});

it("fills a capped list up again after a deletion", async () => {
  store({ groupBy: "year" });
  get.mockResolvedValue(makePage(ROWS, { count: 9000, has_next: true }));
  setup(UP_TO_3);
  await screen.findByText(/Only the first 3 documents/);
  const before = get.mock.calls.length;
  act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
  await waitFor(() => expect(get.mock.calls).toHaveLength(before + 1));
  expect(get.mock.calls.at(-1)?.[0]).toContain("page=1&");
});

describe("a list longer than the limit", () => {
  const listCalls = () => get.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/documents?"));
  const NOTICE = /cannot be sorted by/;
  beforeEach(() => {
    get.mockImplementation(async (path) =>
      path.includes("page=1&")
        ? makePage(ROWS, { count: 5, has_next: true })
        : makePage([makeRow(4), makeRow(5)], { count: 5, page: 2 }),
    );
  });

  it("is sorted by the server, and goes on when the end comes near", async () => {
    const { user } = setup(UP_TO_3);
    expect(await screen.findByText("Loaded 3 of 5")).toBeInTheDocument();
    expect(listCalls()).toEqual(["/documents?ordering=-created&page=1&page_size=3"]);
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "created desc");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // The grid leaves the rows as they came.
    const column = (id: string) => gridColumns.find(({ colId }) => colId === id);
    expect(column("title")?.comparator?.("A", "B")).toBe(0);
    expect(column("tags")).toMatchObject({ sortable: false });
    await user.click(screen.getByRole("button", { name: "scroll to the end" }));
    expect(await screen.findByText("5 documents")).toBeInTheDocument();
    expect(screen.getByText("Document 5")).toBeInTheDocument();
    expect(listCalls().slice(1)).toEqual(["/documents?ordering=-created&page=2&page_size=3"]);
  });

  it("says so when it cannot have the order that was chosen, which is kept", async () => {
    store({ sort: { column: "tags", direction: "asc" } });
    const { user } = setup(UP_TO_3);
    expect(await screen.findByText(/cannot be sorted by Tags, so it shows the newest/)).toBeInTheDocument();
    expect(listCalls()).toEqual(["/documents?page=1&page_size=3"]);
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByText(NOTICE)).not.toBeInTheDocument());
    // A shorter list can have it.
    get.mockImplementation(async () => makePage(ROWS));
    act(() => appEvents.emit("documentsChanged", {}));
    await waitFor(() => expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "tags asc"));
  });

  it("offers only the orders of the server on a phone, and tells the one it has", async () => {
    setViewportWidth(390);
    store({ sort: { column: "storage_path", direction: "asc" } });
    const { user } = setup({ ...UP_TO_3, route: "/documents?tags_any=2" });
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByText("Created ↓")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View options" }));
    const sheet = within(await screen.findByRole("dialog", { name: "View" }));
    // One is left, for grouping.
    expect(sheet.getAllByRole("button", { name: "Storage path" })).toHaveLength(1);
    await user.click(sheet.getByRole("button", { name: "Title" }));
    await waitFor(() => expect(listCalls().at(-1)).toContain("&ordering=title&page=1&"));
    await waitFor(() => expect(screen.queryByText(NOTICE)).not.toBeInTheDocument());
  });

  it.each([
    ["Created", { column: "created", direction: "desc" }],
    ["Descending", { column: "created", direction: "desc" }],
    ["Ascending", { column: "created", direction: "asc" }],
  ])("takes a tap on %s for a choice, although the list has fallen back to that order", async (name, sort) => {
    setViewportWidth(390);
    store({ sort: { column: "tags", direction: "asc" } });
    const { user } = setup(UP_TO_3);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View options" }));
    const sheet = within(await screen.findByRole("dialog", { name: "View" }));
    await user.click(sheet.getByRole("button", { name }));
    await waitFor(() => expect(screen.queryByText(NOTICE)).not.toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem("simplepaperless.documents")!)).toMatchObject({ sort });
  });

  it("has a progress line without an end, unlike a list that comes by itself", async () => {
    const pages = [makePage(ROWS, { count: 5, has_next: true }), new Promise<never>(() => {})];
    get.mockImplementation(async (path) => (path.includes("page=1&") ? pages[0] : pages[1]));
    const { user, unmount } = setup(UP_TO_3);
    await user.click(await screen.findByRole("button", { name: "scroll to the end" }));
    const line = await screen.findByRole("progressbar", { name: "Loading…" });
    expect(line).not.toHaveAttribute("aria-valuenow");
    unmount();
    setup();
    await waitFor(() =>
      expect(screen.getByRole("progressbar", { name: "Loading…" })).toHaveAttribute("aria-valuenow", "60"),
    );
  });

  it("is not cut off for a grouping that the user may not see", async () => {
    store({ groupBy: "storage_path" });
    setup({
      bootstrap: {
        ...UP_TO_3.bootstrap,
        permissions: ALL_PERMISSIONS.filter((p) => p !== "view_storagepath"),
      },
    });
    expect(await screen.findByText("Loaded 3 of 5")).toBeInTheDocument();
    expect(screen.queryByText(/documents are grouped/)).not.toBeInTheDocument();
    expect(listCalls()).toEqual(["/documents?ordering=-created&page=1&page_size=3"]);
  });

  it("falls back to relevance in a search", async () => {
    setViewportWidth(390);
    get.mockImplementation(async () => makePage(ROWS));
    const { user } = setup({ ...UP_TO_3, route: "/documents?query=tax" });
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "View options" }));
    const sheet = within(await screen.findByRole("dialog", { name: "View" }));
    await user.click(sheet.getAllByRole("button", { name: "Storage path" })[1]);
    await waitFor(() => expect(screen.getByText("Storage path ↑")).toBeInTheDocument());
    // It grows beyond the limit.
    get.mockImplementation(async () => makePage(ROWS, { count: 5, has_next: true }));
    act(() => appEvents.emit("documentsChanged", {}));
    expect(await screen.findByText(/by Storage path, so it is sorted by relevance/)).toBeInTheDocument();
    expect(screen.getByText("Sorted by relevance")).toBeInTheDocument();
  });

  it("is refreshed after a deletion, which moves the pages", async () => {
    setup(UP_TO_3);
    await screen.findByText("Loaded 3 of 5");
    act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(listCalls().at(-1)).toContain("page=1&");
  });

  it("is loaded up to the limit once it is grouped", async () => {
    const { user } = setup(UP_TO_3);
    await screen.findByText("Loaded 3 of 5");
    await user.click(screen.getByRole("button", { name: "Group by" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Year" }));
    expect(await screen.findByText(/Only the first 3 documents are grouped/)).toBeInTheDocument();
    expect(listCalls().slice(1)).toEqual(["/documents?page=1&page_size=3"]);
  });
});

describe("bulk actions", () => {
  async function select(options?: RenderOptions) {
    const view = setup(options);
    await view.user.click(await screen.findByRole("button", { name: "tick 1" }));
    await view.user.click(screen.getByRole("button", { name: "tick 2" }));
    const bar = await screen.findByRole("toolbar", { name: "2 selected" });
    return { ...view, bar: within(bar) };
  }
  const sent = () => post.mock.calls.at(-1);

  it("adds and removes tags", async () => {
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Tags" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Change tags of 2 documents" }));
    expect(dialog.getByRole("button", { name: "Apply" })).toBeDisabled();
    await user.click(dialog.getByRole("combobox", { name: "Tags to add" }));
    await user.click(await screen.findByRole("option", { name: /Bank/ }));
    await user.keyboard("{Escape}");
    await user.click(dialog.getByRole("combobox", { name: "Tags to remove" }));
    await user.click(await screen.findByRole("option", { name: /Inbox/ }));
    await user.click(dialog.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("2 documents updated")).toBeInTheDocument();
    expect(sent()).toEqual([
      "/documents/bulk-edit",
      { documents: [1, 2], action: "modify_tags", add_tags: [2], remove_tags: [1] },
    ]);
    // Done: nothing is selected any more.
    await waitFor(() => expect(screen.queryByRole("toolbar")).not.toBeInTheDocument());
  });

  it("sets a correspondent", async () => {
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Correspondent" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: /Zenith/ }));
    await user.click(dialog.getByRole("button", { name: "Apply" }));
    await screen.findByText("2 documents updated");
    expect(sent()?.[1]).toEqual({ documents: [1, 2], action: "set_correspondent", correspondent: 3 });
  });

  it("takes the document type away, and names it so", async () => {
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Type" }));
    await user.click(await screen.findByRole("button", { name: "Remove type" }));
    await screen.findByText("2 documents updated");
    expect(sent()?.[1]).toEqual({ documents: [1, 2], action: "set_document_type", document_type: null });
  });

  it("asks before it deletes", async () => {
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Delete" }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete 2 documents?" }));
    expect(dialog.getByText(/trash of Paperless-ngx/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    get.mockResolvedValue(makePage([ROWS[2]]));
    await user.click(dialog.getByRole("button", { name: /delete|confirm/i }));
    await screen.findByText("2 documents moved to the trash");
    expect(sent()?.[1]).toEqual({ documents: [1, 2], action: "delete" });
    await waitFor(() => expect(screen.queryByText("Water bill")).not.toBeInTheDocument());
  });

  it("keeps the selection when it fails", async () => {
    post.mockRejectedValue(new ApiError(403, "permission_denied", "x"));
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Type" }));
    await user.click(await screen.findByRole("button", { name: "Remove type" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("do not have permission");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("toolbar", { name: "2 selected" })).toBeInTheDocument();
  });

  it("offers no tick for a document the user may not change", async () => {
    await select();
    expect(screen.queryByRole("button", { name: "tick 3" })).not.toBeInTheDocument();
  });

  it("offers only what the user may do", async () => {
    const permissions = [...READ_ONLY, "delete_document" as const];
    const { bar } = await select({ bootstrap: { permissions } });
    expect(bar.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(bar.queryByRole("button", { name: "Tags" })).not.toBeInTheDocument();
  });

  it("has no selection at all for someone who can only look", async () => {
    localStorage.setItem("simplepaperless.documents", JSON.stringify({ groupBy: "tags" }));
    setup({ bootstrap: { permissions: READ_ONLY } });
    await screen.findByText("Tax letter");
    expect(screen.queryByRole("button", { name: /^tick/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Select all/ })).not.toBeInTheDocument();
  });
});

describe("the preview", () => {
  const rowOf = (title: string) =>
    within(screen.getAllByText(title).map((x) => x.closest<HTMLElement>("[data-testid=row]")).find(Boolean)!);
  const eye = (title: string) => rowOf(title).getByRole("button", { name: "Preview" });
  const panel = () => screen.queryByRole("complementary", { name: "Document preview" });
  const file = (id: number) => screen.findByText(new RegExp(`^pdf .*/documents/${id}/preview$`));

  async function openPreview(options?: RenderOptions) {
    const view = setup(options);
    await screen.findByText("Water bill");
    await view.user.click(eye("Water bill"));
    expect(within(panel()!).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
    return view;
  }

  it("opens and closes with the eye, and leaves the list where it is", async () => {
    const { user, router } = await openPreview();
    await file(1);
    expect(eye("Water bill")).toHaveAttribute("aria-pressed", "true");
    expect(eye("Tax letter")).toHaveAttribute("aria-pressed", "false");
    expect(router.state.location.pathname).toBe("/documents");
    await user.click(eye("Water bill"));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
  });

  it("follows a click and the arrow keys while it is open", async () => {
    const { user, router } = await openPreview();
    await user.click(screen.getByText("Tax letter"));
    expect(within(panel()!).getByRole("heading", { name: "Tax letter" })).toBeInTheDocument();
    await file(2);
    await user.click(screen.getByRole("button", { name: "arrow to 3" }));
    expect(within(panel()!).getByRole("heading", { name: "Old scan" })).toBeInTheDocument();
    await file(3);
    expect(router.state.location.pathname).toBe("/documents");
  });

  it("does not open by itself when the arrow keys move", async () => {
    const { user } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "arrow to 2" }));
    expect(panel()).not.toBeInTheDocument();
  });

  it.each([
    ["Enter", "enter on 2", "/documents/2"],
    ["its button", "Open", "/documents/1"],
  ])("opens the document with %s", async (_how, name, path) => {
    const { user, router } = await openPreview();
    await user.click(screen.getByRole("button", { name }));
    expect(router.state.location.pathname).toBe(path);
  });

  it("opens the document with a double click, and stays on it", async () => {
    const { user, router } = await openPreview();
    await user.dblClick(screen.getByText("Tax letter"));
    expect(router.state.location.pathname).toBe("/documents/2");
    await act(() => router.navigate("/documents"));
    expect(within(panel()!).getByRole("heading", { name: "Tax letter" })).toBeInTheDocument();
  });

  it("closes on Escape, but not while a document covers the list", async () => {
    const { user, router } = await openPreview();
    const shown = await file(1);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.keyboard("{Escape}");
    // Out of reach, but kept: its page and zoom are still there afterwards.
    expect(panel()).not.toBeInTheDocument();
    expect(shown.closest("[inert]")).not.toBeNull();
    await act(() => router.navigate("/documents"));
    expect(panel()).toBeInTheDocument();
    expect(shown).toBeInTheDocument();
    expect(shown.closest("[inert]")).toBeNull();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
  });

  it("closes when its document is deleted", async () => {
    await openPreview();
    act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
    expect(screen.getByText("Tax letter")).toBeInTheDocument();
  });

  /** The gateway with one document that others change too. */
  function serve(document: DocumentRow, listed: (path: string) => DocumentRow[]) {
    const server = { document };
    get.mockImplementation(async (path) =>
      path.startsWith("/documents?") ? makePage(listed(path)) : server.document,
    );
    vi.mocked(api.patch).mockReset().mockImplementation(async (_path, body) => {
      server.document = { ...server.document, ...(body as object) };
      return server.document as never;
    });
    return server;
  }

  it("keeps a document that an edit in the panel takes out of the list, until the filter changes", async () => {
    serve(ROWS[0], (path) => (path.includes("2") ? [ROWS[1]] : ROWS));
    const { user } = await openPreview({ route: "/documents?tags_any=1" });
    await user.click(screen.getByRole("button", { name: "Remove tag Inbox" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/documents/1", { tags: [3] }));
    // The list follows: the row is gone from it, the title in the panel is the only one left.
    await waitFor(() => expect(screen.getAllByText("Water bill")).toHaveLength(1));
    expect(within(panel()!).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /^Bank/ }));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
  });

  it("keeps the last document of the list too, but not once it is deleted", async () => {
    let inbox = [ROWS[0]];
    serve(ROWS[0], () => inbox);
    const { user } = await openPreview({ route: "/documents?tags_any=1" });
    inbox = [];
    await user.click(screen.getByRole("button", { name: "Remove tag Inbox" }));
    expect(await screen.findByText("No documents match")).toBeInTheDocument();
    // A panel that closes is still there while it slides out.
    await act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(within(panel()!).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
    act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
  });

  const lastPatch = () => vi.mocked(api.patch).mock.calls.at(-1)?.[1];
  const addTag = async (user: Awaited<ReturnType<typeof openPreview>>["user"], name: RegExp) => {
    await user.click(screen.getByRole("button", { name: "Add tag" }));
    await user.click(await screen.findByRole("option", { name }));
    await user.keyboard("{Escape}");
  };

  it("does not remove a tag that was added elsewhere after the list was loaded", async () => {
    const server = serve({ ...ROWS[0], tags: [3] }, () => [{ ...ROWS[0], tags: [3] }]);
    const { user } = await openPreview();
    server.document = { ...server.document, tags: [3, 2] };
    await addTag(user, /^Inbox/);
    await waitFor(() => expect(lastPatch()).toEqual({ tags: [3, 2, 1] }));
  });

  it("keeps what the full page saved for a document that is not in the list any more", async () => {
    let inbox = [ROWS[0]];
    const server = serve(ROWS[0], () => inbox);
    const { user, router } = await openPreview({ route: "/documents?tags_any=1" });
    inbox = [];
    await user.click(screen.getByRole("button", { name: "Remove tag Inbox" }));
    await screen.findByText("No documents match");
    await user.click(screen.getByRole("button", { name: "Open" }));
    server.document = { ...server.document, tags: [3, 2] };
    act(() => appEvents.emit("documentsChanged", { ids: [1] }));
    await act(() => router.navigate("/documents?tags_any=1"));
    expect(await screen.findByRole("button", { name: "Remove tag Bank" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove tag Home" }));
    await waitFor(() => expect(lastPatch()).toEqual({ tags: [2] }));
  });

  it("closes when its document turns out to be gone", async () => {
    let answer!: (err: Error) => void;
    const gone = new Promise<never>((_, reject) => (answer = reject));
    get.mockImplementation((path) =>
      path.startsWith("/documents?") ? Promise.resolve(makePage(ROWS)) : gone,
    );
    await openPreview();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/documents/1"));
    await act(async () => answer(new ApiError(404, "not_found", "Gone")));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
    expect(screen.queryByText("Water bill")).not.toBeInTheDocument();
    expect(screen.getByText("Tax letter")).toBeInTheDocument();
  });

  it("remembers whether its details are folded", async () => {
    const { user, unmount } = await openPreview();
    await user.click(screen.getByRole("button", { name: "Hide details" }));
    expect(screen.getByRole("button", { name: "Show details" })).toHaveAttribute("aria-expanded", "false");
    unmount();
    await openPreview();
    expect(screen.getByRole("button", { name: "Show details" })).toBeInTheDocument();
  });

  it.each([
    [1280, "Hide details"],
    [800, "Show details"],
  ])("starts at %i px with a button to %s", async (width, name) => {
    setViewportWidth(width);
    await openPreview();
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });

  it("closes when a filter takes its document away, but only once the answer is there", async () => {
    const { user } = await openPreview();
    let answer!: (page: ReturnType<typeof makePage>) => void;
    get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await user.click(screen.getByRole("checkbox", { name: /^Bank/ }));
    await waitFor(() => expect(lastListCall()).toContain("tags_any=2"));
    expect(panel()).toBeInTheDocument();
    await act(async () => answer(makePage([ROWS[1]])));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
    expect(screen.getByText("Tax letter")).toBeInTheDocument();
  });

  it("shows an archived picture as the PDF it is", async () => {
    const scan = { mime_type: "image/jpeg", original_file_name: "1.jpg" };
    get.mockResolvedValue(makePage([{ ...ROWS[0], ...scan, archived_file_name: "1.pdf" }]));
    await openPreview();
    await file(1);
  });

  describe("goes on from where the document was after an edit has moved it", () => {
    const LOOSE = [
      makeRow(10, { title: "In a folder", storage_path: 11, correspondent: 4 }),
      makeRow(11, { title: "After it", storage_path: 11, correspondent: 4 }),
      ...[6, 7, 8].map((id) => makeRow(id, { title: `Loose ${id}`, tags: [2] })),
    ];
    beforeEach(() => {
      withApi = true;
    });
    afterEach(() => {
      withApi = false;
    });

    async function start(prefs: object) {
      localStorage.setItem("simplepaperless.documents", JSON.stringify(prefs));
      const rows = new Map(LOOSE.map((row) => [row.id, row]));
      get.mockImplementation(async (path) =>
        path.startsWith("/documents?") ? makePage([...rows.values()]) : rows.get(Number(path.split("/").at(-1))),
      );
      const view = setup();
      await screen.findByText("Loose 7");
      await view.user.click(eye("Loose 7"));
      return {
        ...view,
        change: async (values: Partial<DocumentRow>) => {
          rows.set(7, { ...rows.get(7)!, ...values });
          act(() => appEvents.emit("documentsChanged", { ids: [7] }));
        },
        next: async () => {
          await view.user.click(within(panel()!).getByRole("button", { name: "Next document" }));
          return within(panel()!).getByRole("heading").textContent;
        },
      };
    }
    const headers = () => screen.queryAllByTestId("group").map((g) => g.textContent);

    it.each([true, false])("when folders were switched, from %s", async (storagePathFolders) => {
      const { user, change, next } = await start({ groupBy: "storage_path", storagePathFolders });
      await user.click(screen.getByRole("button", { name: "Group by: Storage path" }));
      await user.click(await screen.findByRole("menuitemcheckbox", { name: "Show as folders" }));
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
      await change({ storage_path: 11 });
      await waitFor(() => expect(headers()).toContain("No storage path2"));
      expect(await next()).toBe("Loose 8");
    });

    it("when it was grouped by something else", async () => {
      const { user, change, next } = await start({ groupBy: "tags" });
      await user.click(screen.getByRole("button", { name: "Group by: Tags" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Correspondent" }));
      await waitFor(() => expect(headers()).toContain("No correspondent3"));
      await change({ correspondent: 4 });
      await waitFor(() => expect(headers()).toContain("No correspondent2"));
      expect(await next()).toBe("Loose 8");
    });

    it("when its folder was closed while the grouping changed", async () => {
      const { user, change, next } = await start({
        groupBy: "tags",
        collapsed: { correspondent: ["__not_set__"] },
      });
      await user.click(screen.getByRole("button", { name: "Group by: Tags" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Correspondent" }));
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
      await user.click(await screen.findByRole("button", { name: "Expand No correspondent" }));
      await screen.findByText("Loose 8");
      await change({ correspondent: 4 });
      await waitFor(() => expect(headers()).toContain("No correspondent2"));
      expect(await next()).toBe("Loose 8");
    });
  });

  it("marks a document in every group it is in", async () => {
    localStorage.setItem("simplepaperless.documents", JSON.stringify({ groupBy: "tags" }));
    const { user } = setup();
    const eyes = () => screen.getAllByRole("button", { name: "Preview", pressed: true });
    await screen.findAllByText("Water bill");
    await user.click(eye("Water bill"));
    await waitFor(() => expect(eyes()).toHaveLength(2));
  });

  it("keeps the selection and its bar apart", async () => {
    const { user } = await openPreview();
    await user.click(screen.getByRole("button", { name: "tick 2" }));
    expect(await screen.findByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
    expect(within(panel()!).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
  });
});

describe("on a phone", () => {
  beforeEach(() => setViewportWidth(390));

  it("has no eye: a tap opens the document on its preview", async () => {
    setup();
    await screen.findByText("Water bill");
    expect(screen.queryByRole("button", { name: "Preview" })).not.toBeInTheDocument();
  });

  it("shows one composite row per document", async () => {
    setup();
    const row = (await screen.findByText("Water bill")).closest<HTMLElement>("[data-testid=row]")!;
    expect(within(row).getByText(/^Aqua Water · /)).toBeInTheDocument();
    expect(within(row).getByText("Inbox")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Filters" })).not.toBeInTheDocument();
  });

  it("filters in a sheet that tells how many are left", async () => {
    const { user, router } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "Show filters" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Filters" }));
    get.mockResolvedValue(makePage([ROWS[1]]));
    await user.click(sheet.getByRole("checkbox", { name: /^Bank/ }));
    await user.click(await sheet.findByRole("button", { name: "Show 1 document" }));
    expect(router.state.location.search).toBe("?tags_any=2");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Show filters, 1 active" })).toBeInTheDocument();
  });

  it("groups and sorts from one sheet", async () => {
    const { user } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "View options" }));
    const sheet = within(await screen.findByRole("dialog", { name: "View" }));
    await user.click(sheet.getByRole("button", { name: "Year" }));
    await user.click(sheet.getByRole("button", { name: "Title" }));
    await waitFor(() => expect(screen.getAllByTestId("group")).toHaveLength(3));
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "title asc");
  });

  it("selects by tapping once in selection mode", async () => {
    const { user, router } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "View options" }));
    await user.click(await screen.findByRole("button", { name: "Select" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByText("Water bill"));
    expect(await screen.findByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/documents");
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    await user.click(screen.getByText("Water bill"));
    expect(router.state.location.pathname).toBe("/documents/1");
  });

  it("starts selecting with a long press, and does not open the document", async () => {
    const { router } = setup();
    const title = await screen.findByText("Water bill");
    fireEvent.pointerDown(title, { pointerType: "touch", isPrimary: true, clientX: 9, clientY: 9 });
    expect(await screen.findByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
    fireEvent.pointerUp(title);
    fireEvent.click(title);
    expect(router.state.location.pathname).toBe("/documents");
    expect(screen.getByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
  });
});

describe("storage paths", () => {
  const PLACED = [
    makeRow(1, { title: "Statement", storage_path: 11 }),
    makeRow(2, { title: "Lease", storage_path: 14 }),
    makeRow(3, { title: "Keys", storage_path: 13 }),
    makeRow(4, { title: "Loose" }),
    makeRow(5, { title: "Blood test", storage_path: 98 }),
    makeRow(6, { title: "X-ray", storage_path: 99 }),
  ];
  const headers = () => screen.getAllByTestId("group").map((g) => g.textContent);
  beforeEach(() => {
    get.mockResolvedValue(makePage(PLACED));
  });

  it("groups by full name, with the hidden ones together at the end", async () => {
    store({ groupBy: "storage_path", storagePathFolders: false });
    setup();
    await screen.findByText("Statement");
    expect(headers()).toEqual([
      "No storage path1", "Finance/Bank1", "Home1", "Home/Contracts1", "Not visible to you2",
    ]);
  });

  it("groups in folders by itself, also where version 0.2.0 has stored that it does not", async () => {
    store({ groupBy: "storage_path", openSections: ["storagePath"], nestStoragePaths: false });
    setup();
    await screen.findByText("Statement");
    expect(headers()).toEqual([
      "Finance1", "Bank1", "Home2", "Contracts1", "Not visible to you2", "No storage path1",
    ]);
    expect(screen.getByRole("checkbox", { name: "Finance, 8 documents" })).toBeInTheDocument();
  });

  it("turns the folders of the groups and the filter off and on with one switch, and remembers it", async () => {
    store({ groupBy: "storage_path", openSections: ["storagePath"] });
    const { user, unmount } = setup();
    await screen.findByText("Statement");
    expect(headers()).toContain("Contracts1");
    await user.click(screen.getByRole("button", { name: "Group by: Storage path" }));
    const item = await screen.findByRole("menuitemcheckbox", { name: "Show as folders" });
    expect(item).toHaveAccessibleDescription(/Files stay where they are/);
    expect(item).toBeChecked();
    await user.click(item);
    expect(item).not.toBeChecked();
    await waitFor(() => expect(headers()).toContain("Home/Contracts1"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(screen.getByRole("checkbox", { name: "Finance/Bank, 3 documents" })).toBeInTheDocument();
    unmount();

    setup();
    await screen.findByText("Statement");
    expect(headers()).toContain("Home/Contracts1");
    await user.click(screen.getByRole("button", { name: "Show as folders" }));
    await waitFor(() => expect(headers()).toContain("Contracts1"));
    expect(screen.getByRole("checkbox", { name: "Finance, 8 documents" })).toBeInTheDocument();
  });

  it("moves the documents in with their folder, also on a phone", async () => {
    setViewportWidth(390);
    store({ groupBy: "storage_path" });
    const { unmount } = setup();
    const start = async (title: string) => {
      const text = await screen.findByText(title);
      return getComputedStyle(text.parentElement!.parentElement!).paddingLeft;
    };
    // Home, Home/Contracts and the documents without one; 16 px is where a row starts.
    expect([await start("Keys"), await start("Lease"), await start("Loose")]).toEqual(["28px", "40px", "28px"]);
    unmount();
    store({ groupBy: "storage_path", storagePathFolders: false });
    setup();
    expect([await start("Keys"), await start("Lease")]).toEqual(["16px", "16px"]);
  });

  it("collapses a folder with everything in it, also at once for all", async () => {
    store({ groupBy: "storage_path" });
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Collapse Home" }));
    await waitFor(() => expect(screen.queryByText("Lease")).not.toBeInTheDocument());
    expect(headers()).toContain("Home2");
    await user.click(screen.getByRole("button", { name: "Collapse all" }));
    await waitFor(() =>
      expect(headers()).toEqual(["Finance1", "Home2", "Not visible to you2", "No storage path1"]),
    );
    await user.click(screen.getByRole("button", { name: "Expand Home" }));
    // What is inside was collapsed as well.
    expect(await screen.findByText("Keys")).toBeInTheDocument();
    expect(screen.queryByText("Lease")).not.toBeInTheDocument();
  });

  it("stores no part of a folder's name when it is collapsed, and still has it closed after a reload", async () => {
    store({ groupBy: "storage_path" });
    const { user, unmount } = setup();
    await user.click(await screen.findByRole("button", { name: "Collapse Home/Contracts" }));
    await waitFor(() => expect(screen.queryByText("Lease")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Collapse Finance" }));
    await waitFor(() => expect(screen.queryByText("Statement")).not.toBeInTheDocument());
    const stored = localStorage.getItem("simplepaperless.documents")!;
    expect(JSON.parse(stored).collapsed).toEqual({ storage_path: ["f2:14", "f1:11"] });
    expect(stored).not.toMatch(/finance|bank|home|contracts/i);
    unmount();

    setup();
    expect(await screen.findByText("Keys")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand Finance" })).toBeInTheDocument();
    expect(screen.queryByText("Lease")).not.toBeInTheDocument();
  });

  it("takes the names an older version has stored out of the browser", async () => {
    store({
      groupBy: "storage_path",
      hiddenColumns: ["added"],
      collapsed: { storage_path: ["/finance", "/home/contracts", "13"], year: ["2024"] },
    });
    setup();
    await screen.findByText("Statement");
    const stored = localStorage.getItem("simplepaperless.documents")!;
    expect(stored).not.toMatch(/finance|contracts/);
    expect(JSON.parse(stored)).toMatchObject({
      groupBy: "storage_path",
      hiddenColumns: ["added"],
      collapsed: { storage_path: ["13"], year: ["2024"] },
    });
  });

  it("writes nothing on a visit when there is nothing to take out", async () => {
    const before = { groupBy: "storage_path", collapsed: { storage_path: ["f1:11"] }, fromNewerVersion: 1 };
    store(before);
    setup();
    await screen.findByText("Keys");
    expect(JSON.parse(localStorage.getItem("simplepaperless.documents")!)).toEqual(before);
  });

  it("has a column that is hidden at first, for old preferences too", async () => {
    const columnOrder = ["title", "correspondent", "document_type", "tags", "created", "added"];
    store({ columnOrder, hiddenColumns: ["added"] });
    const { user } = setup();
    await screen.findByText("Statement");
    expect(screen.getByTestId("headings")).not.toHaveTextContent("Storage path");
    await user.click(screen.getByRole("tab", { name: /^Columns/ }));
    await user.click(await screen.findByRole("checkbox", { name: "Storage path" }));
    await waitFor(() => expect(screen.getByTestId("headings")).toHaveTextContent("Type|Storage path|Tags"));
    expect(rowTexts()[0]).toContain("Finance/Bank");
    expect(rowTexts()[4]).toContain("Not visible to you");
  });

  it("sets it for many documents, or takes it away", async () => {
    get.mockImplementation(async (path) => (path.startsWith("/documents?") ? makePage(PLACED) : PLACED[0]));
    const { user } = setup();
    const choose = async () => {
      await user.click(await screen.findByRole("button", { name: "tick 1" }));
      const bar = within(await screen.findByRole("toolbar", { name: "1 selected" }));
      await user.click(bar.getByRole("button", { name: "Storage path" }));
      return within(await screen.findByRole("dialog", { name: "Set storage path of 1 document" }));
    };
    let dialog = await choose();
    expect(dialog.getByText(/moves the files when the storage path changes/)).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Remove storage path" }));
    await waitFor(() =>
      expect(post.mock.calls.at(-1)?.[1]).toEqual({ documents: [1], action: "set_storage_path", storage_path: null }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    dialog = await choose();
    await user.click(dialog.getByRole("combobox", { name: "Storage path" }));
    await user.click(await screen.findByRole("option", { name: /Finance\/Taxes/ }));
    await user.click(dialog.getByRole("button", { name: "Apply" }));
    await waitFor(() =>
      expect(post.mock.calls.at(-1)?.[1]).toEqual({ documents: [1], action: "set_storage_path", storage_path: 12 }),
    );
  });

  it("is absent everywhere without the permission", async () => {
    store({ groupBy: "storage_path", hiddenColumns: [] });
    const { user } = setup({
      bootstrap: { permissions: ALL_PERMISSIONS.filter((p) => p !== "view_storagepath") },
    });
    await screen.findByText("Statement");
    expect(screen.queryAllByTestId("group")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "tick 1" }));
    await user.click(screen.getByRole("tab", { name: /^Columns/ }));
    expect(await screen.findByRole("checkbox", { name: "Correspondent" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Group by" }));
    expect(await screen.findByRole("menuitemradio", { name: "Tags" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/storage path|Show as folders/i);
  });
});

describe("nested tags", () => {
  const TAGGED = [
    makeRow(1, { title: "Statement", tags: [2, 20] }),
    makeRow(2, { title: "Assessment", tags: [20, 21, 22] }),
    makeRow(3, { title: "Mortgage", tags: [3, 2, 20] }),
    makeRow(4, { title: "Receipt", tags: [20] }),
    makeRow(5, { title: "Loose" }),
    makeRow(6, { title: "Secret", tags: [77] }),
  ];
  const nested: RenderOptions = { reference: { ...REFERENCE, tags: NESTED_TAGS } };
  /** Headers and titles in the order of the list. */
  const list = () =>
    [...document.querySelectorAll('[data-testid="group"], [data-testid="row"]')].map(
      (node) =>
        (node.getAttribute("data-testid") === "group" ? "# " : "") +
        (TAGGED.find(({ title }) => node.textContent!.includes(title))?.title ?? node.textContent),
    );
  beforeEach(() => {
    get.mockImplementation(
      async (path) => TAGGED.find(({ id }) => path === `/documents/${id}`) ?? makePage(TAGGED),
    );
  });

  it("lists a document only under its deepest tags, once in each branch", async () => {
    store({ groupBy: "tags" });
    setup(nested);
    await screen.findByText("Loose");
    expect(list()).toEqual([
      "# Home1", "Mortgage",
      // Each document of the branch once.
      "# Money4", "Receipt",
      "# Bank2", "Statement", "Mortgage",
      "# Taxes1", "# Tax 20251", "Assessment",
      "# Unknown (#77)1", "Secret",
      "# No tags1", "Loose",
    ]);
  });

  it("turns nesting off and on for the groups and the filter, and remembers it", async () => {
    store({ groupBy: "tags", openSections: ["tags"] });
    const { user, unmount } = setup(nested);
    await screen.findByText("Loose");
    expect(screen.queryByRole("checkbox", { name: /Bank, / })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Group by: Tags" }));
    const item = await screen.findByRole("menuitemcheckbox", { name: "Show nested" });
    expect(item).toBeChecked();
    expect(item).toHaveAccessibleDescription(/only under the deepest tags/);
    await user.click(item);
    await user.keyboard("{Escape}");
    const flat = [
      "# No tags1", "Loose", "# Bank2", "Statement", "Mortgage", "# Home1", "Mortgage",
      "# Money4", "Statement", "Assessment", "Mortgage", "Receipt",
      "# Tax 20251", "Assessment", "# Taxes1", "Assessment", "# Unknown (#77)1", "Secret",
    ];
    await waitFor(() => expect(list()).toEqual(flat));
    expect(await screen.findByRole("checkbox", { name: /^Bank, / })).toBeInTheDocument();
    unmount();
    setup(nested);
    await screen.findByText("Loose");
    expect(list()).toEqual(flat);
    await user.click(screen.getByRole("button", { name: "Show nested" }));
    await waitFor(() => expect(list()[0]).toBe("# Home1"));
  });

  it("is not to be seen while no tag has a parent, or none that this user may see", async () => {
    store({ groupBy: "tags", openSections: ["tags"] });
    const orphans = REFERENCE.tags.map((tag) => (tag.id === 2 ? { ...tag, parent: 99 } : tag));
    const { user } = setup({ reference: { ...REFERENCE, tags: orphans } });
    await screen.findByText("Loose");
    expect(list().filter((line) => line.startsWith("#"))[0]).toBe("# No tags1");
    expect(screen.queryByRole("button", { name: "Show nested" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Group by: Tags" }));
    expect(await screen.findByRole("menuitemcheckbox", { name: "Show as folders" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitemcheckbox", { name: "Show nested" })).not.toBeInTheDocument();
  });

  it("moves the documents in on a phone, as with folders", async () => {
    setViewportWidth(390);
    store({ groupBy: "tags" });
    setup(nested);
    const start = async (title: string) =>
      getComputedStyle((await screen.findByText(title)).parentElement!.parentElement!).paddingLeft;
    expect([await start("Receipt"), await start("Statement"), await start("Assessment"), await start("Loose")]).toEqual([
      "28px", "40px", "52px", "28px",
    ]);
  });

  it("sends whole branches from the bulk dialog", async () => {
    const { user } = setup(nested);
    await user.click(await screen.findByRole("button", { name: "tick 1" }));
    const bar = await screen.findByRole("toolbar", { name: "1 selected" });
    await user.click(within(bar).getByRole("button", { name: "Tags" }));
    const dialog = within(await screen.findByRole("dialog"));
    const pick = async (field: string, name: RegExp) => {
      await user.click(dialog.getByRole("combobox", { name: field }));
      await user.click(await screen.findByRole("option", { name }));
      await user.keyboard("{Escape}");
    };
    await pick("Tags to remove", /Money(?! ›)/);
    // Bank needs Money: the last choice counts, and what is below Taxes still goes.
    await pick("Tags to add", /Bank/);
    await user.click(dialog.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls.at(-1)?.[1]).toMatchObject({ add_tags: [20, 2], remove_tags: [22, 21] });
  });
});
