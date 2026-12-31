import { act, waitFor } from "@testing-library/react";
import { createGrid, type ColDef } from "ag-grid-community";
import i18n from "@/i18n";
import "@/lib/agGridSetup";
import { renderWithProviders } from "@/test/render";
import type { DocumentRow } from "@/types";
import { INBOX_COLUMN } from "./inbox";
import { COLUMN_IDS, DEFAULT_PREFS, MAX_COLUMN_WIDTH, type DocumentPrefs } from "./prefs";
import { makeRow, REFERENCE } from "./testRows";
import { keyBelongsToButton, useDesktopColumns, usePhoneColumns, type TitleSpace } from "./useColumns";

const NOT_MEASURED: TitleSpace = { room: null, held: null, grabbed: false };

function columnsWith(prefs: Partial<DocumentPrefs> = {}, space = NOT_MEASURED, serverSorted = false, withInbox = false) {
  let columns: ReturnType<typeof useDesktopColumns> = [];
  function Probe() {
    columns = useDesktopColumns({ ...DEFAULT_PREFS, ...prefs }, null, serverSorted, space, withInbox);
    return null;
  }
  renderWithProviders(<Probe />, { reference: REFERENCE });
  return columns;
}

it("starts with the file type: narrow at first, not sortable, and with its name as text", () => {
  const [first, second] = columnsWith();
  expect([first.colId, second.colId]).toEqual(["file_type", "title"]);
  expect(first).toMatchObject({ headerName: "File type", sortable: false, hide: false, width: 44, minWidth: 44 });
  const text = first.valueFormatter as (params: { value: unknown }) => string;
  expect(text({ value: "application/pdf" })).toBe("PDF document");
  expect(text({ value: "image/png" })).toBe("PNG image");
  expect(text({ value: "application/x-odd" })).toBe("application/x-odd");
  expect(text({ value: null })).toBe("Unknown file type");
});

it("can hide the file type", () => {
  expect(columnsWith({ hiddenColumns: ["file_type"] })[0].hide).toBe(true);
});

it("lets every column be made wider and narrower, up to the width that can be stored", () => {
  const columns = columnsWith({ hiddenColumns: [] });
  expect(columns.filter(({ resizable }) => resizable === false)).toEqual([]);
  // The title has none: the room on a very wide screen may be more.
  const limited = columns.filter(({ colId }) => colId !== "title");
  expect(new Set(limited.map(({ maxWidth }) => maxWidth))).toEqual(new Set([MAX_COLUMN_WIDTH]));
});

describe("the columns of dates", () => {
  const DATES = ["created", "added", "modified"];
  afterEach(() => act(async () => void (await i18n.changeLanguage("en"))));

  it("are as wide as the dates of the language need, at once when it changes", async () => {
    let columns: ColDef[] = [];
    // The title has 260 px as long as the others leave it that much.
    const space = { ...NOT_MEASURED, room: 854 + 260 };
    function Probe() {
      columns = useDesktopColumns(DEFAULT_PREFS, null, false, space, false);
      return null;
    }
    renderWithProviders(<Probe />, { reference: REFERENCE });
    const widths = () => columns.filter(({ colId }) => DATES.includes(colId!)).map(({ width }) => width);
    const title = () => columns.find(({ colId }) => colId === "title")!;
    expect(widths()).toEqual([120, 120, 120]);
    expect(title().flex).toBe(1);

    await act(async () => void (await i18n.changeLanguage("zh-CN")));
    await waitFor(() => expect(widths()).toEqual([131, 131, 131]));
    // What they need more is counted.
    expect(title()).toMatchObject({ flex: null, width: 260 });
  });

  it("keep the width the user gave them", async () => {
    await act(async () => void (await i18n.changeLanguage("zh-CN")));
    const columns = columnsWith({ columnWidths: { created: 95 } });
    const width = (id: string) => columns.find(({ colId }) => colId === id)!.width;
    expect(width("created")).toBe(95);
    expect(width("added")).toBe(131);
  });
});

describe("the title", () => {
  const title = (prefs?: Partial<DocumentPrefs>, space?: Partial<TitleSpace>) =>
    columnsWith(prefs, { ...NOT_MEASURED, ...space }).find(({ colId }) => colId === "title")!;
  // 44 for the file type, and 810 for the others that are not hidden.
  const OTHERS = 854;

  it("takes the room there is, and can be made narrower than 260 px by its own edge only", () => {
    expect(title(undefined, { room: OTHERS + 260 })).toMatchObject({ flex: 1, minWidth: 260 });
    expect(title(undefined, { room: OTHERS + 260, grabbed: true })).toMatchObject({ flex: 1, minWidth: 120 });
    // Nothing is known about the room before the first measurement.
    expect(title()).toMatchObject({ flex: 1, minWidth: 260 });
  });

  it("has 260 px where there is less, and can be dragged down to 120 px too", () => {
    expect(title(undefined, { room: OTHERS + 259 })).toMatchObject({ flex: null, width: 260, minWidth: 120 });
  });

  it("counts the widths the user has given the others, and not the hidden ones", () => {
    const wider = { columnWidths: { tags: 189 } };
    expect(title(wider, { room: OTHERS + 260 }).flex).toBeNull();
    expect(title(wider, { room: OTHERS + 261 }).flex).toBe(1);
    const hiddenColumns = [...DEFAULT_PREFS.hiddenColumns, "tags" as const];
    expect(title({ ...wider, hiddenColumns }, { room: OTHERS + 260 - 188 }).flex).toBe(1);
  });

  it("keeps the width the user gave it, whatever the room", () => {
    const prefs = { columnWidths: { title: 150 } };
    expect(title(prefs, { room: 3000, held: 700 })).toMatchObject({ flex: null, width: 150, minWidth: 120 });
    expect(title(prefs)).toMatchObject({ flex: null, width: 150, minWidth: 120 });
  });

  it("stays as it is while it is held", () => {
    expect(title(undefined, { room: 3000, held: 700 })).toMatchObject({ flex: null, width: 700 });
  });
});

describe("a list that the server has sorted", () => {
  const SORTABLE = [
    "title", "correspondent", "document_type", "created", "added", "archive_serial_number", "page_count", "modified",
  ];
  const sortable = (columns: ColDef[]) =>
    columns.filter((column) => column.sortable !== false && column.colId !== "row").map(({ colId }) => colId);
  const compare = (columns: ColDef[], id: string) => {
    const comparator = columns.find(({ colId }) => colId === id)?.comparator as (a: unknown, b: unknown) => number;
    return comparator("a", "b");
  };

  it("can be sorted only by what the server can sort by, and is not sorted again", () => {
    const columns = columnsWith({}, undefined, true);
    expect(sortable(columns)).toEqual(SORTABLE);
    for (const id of SORTABLE) expect(compare(columns, id)).toBe(0);
    expect(sortable(columnsWith())).toEqual(expect.arrayContaining(["tags", "storage_path", "original_file_name"]));
    expect(compare(columnsWith(), "title")).toBe(-1);
  });

  it.each(["asc", "desc"] as const)("keeps its order in the grid, also with a page more (%s)", (direction) => {
    // Without the renderers, which are for the grid's React wrapper.
    const { colId, field, comparator, sortable } = columnsWith({}, undefined, true).find((c) => c.colId === "title")!;
    const columnDefs = [{ colId, field, comparator, sortable, sort: direction }];
    const api = createGrid<DocumentRow>(document.createElement("div"), {
      columnDefs,
      rowData: [makeRow(2), makeRow(9), makeRow(1)],
      getRowId: ({ data }) => String(data.id),
    });
    const shown = () => {
      const ids: number[] = [];
      api.forEachNodeAfterFilterAndSort(({ data }) => ids.push(data!.id));
      return ids;
    };
    expect(shown()).toEqual([2, 9, 1]);
    api.setGridOption("rowData", [makeRow(2), makeRow(9), makeRow(1), makeRow(7), makeRow(3)]);
    expect(shown()).toEqual([2, 9, 1, 7, 3]);
    // Another order from the server, of rows that the grid knows.
    api.setGridOption("rowData", [makeRow(3), makeRow(1), makeRow(9)]);
    expect(shown()).toEqual([3, 1, 9]);
    api.destroy();
  });

  it("is the same on a phone", () => {
    let columns: ColDef[] = [];
    function Probe() {
      columns = usePhoneColumns({ column: "title", direction: "desc" }, true, () => null);
      return null;
    }
    renderWithProviders(<Probe />, { reference: REFERENCE });
    expect(sortable(columns)).toEqual(SORTABLE);
    expect(columns.find(({ sort }) => sort)).toMatchObject({ colId: "title", sort: "desc" });
    expect(compare(columns, "title")).toBe(0);
  });
});

describe("the inbox column", () => {
  const withInbox = (space = NOT_MEASURED) => columnsWith({}, space, false, true);

  it("is there only when it is asked for, as the last one", () => {
    expect(columnsWith().map(({ colId }) => colId)).not.toContain(INBOX_COLUMN);
    expect(withInbox().map(({ colId }) => colId)).toEqual([...COLUMN_IDS, INBOX_COLUMN]);
  });

  it("stands at the right edge, and is not the user's to arrange", () => {
    expect(withInbox().at(-1)).toMatchObject({
      headerName: "Remove from inbox",
      pinned: "right",
      lockPinned: true,
      lockPosition: "right",
      suppressMovable: true,
      resizable: false,
      sortable: false,
      width: 44,
    });
    expect(COLUMN_IDS).not.toContain(INBOX_COLUMN);
  });

  it("takes nothing off the room of the title, which is measured beside it", () => {
    const title = (room: number) => withInbox({ ...NOT_MEASURED, room }).find(({ colId }) => colId === "title")!;
    expect(title(854 + 260).flex).toBe(1);
    expect(title(854 + 259).flex).toBeNull();
  });
});

it("leaves the keys of a button in a cell to the button, and Tab to the way there", () => {
  const cell = document.createElement("div");
  const button = cell.appendChild(document.createElement("button"));
  const empty = document.createElement("div");
  const kept = (target: Element, key: string, shiftKey = false) => {
    let event!: KeyboardEvent;
    target.addEventListener("keydown", (e) => (event = e as KeyboardEvent), { once: true });
    target.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey }));
    return keyBelongsToButton({ event } as Parameters<typeof keyBelongsToButton>[0]);
  };
  expect(["Enter", " ", "Tab", "ArrowDown"].map((key) => kept(button, key))).toEqual([true, true, false, false]);
  expect(["Enter", " ", "Tab", "ArrowDown"].map((key) => kept(cell, key))).toEqual([false, false, true, false]);
  expect(kept(cell, "Tab", true)).toBe(false);
  // Without a button the browser would go to that of some other row.
  expect(kept(empty, "Tab")).toBe(false);
});
