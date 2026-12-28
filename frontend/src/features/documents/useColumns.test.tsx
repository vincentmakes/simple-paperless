import { renderWithProviders } from "@/test/render";
import { DEFAULT_PREFS, MAX_COLUMN_WIDTH, type DocumentPrefs } from "./prefs";
import { REFERENCE } from "./testRows";
import { useDesktopColumns, type TitleSpace } from "./useColumns";

const NOT_MEASURED: TitleSpace = { room: null, held: null, grabbed: false };

function columnsWith(prefs: Partial<DocumentPrefs> = {}, space = NOT_MEASURED) {
  let columns: ReturnType<typeof useDesktopColumns> = [];
  function Probe() {
    columns = useDesktopColumns({ ...DEFAULT_PREFS, ...prefs }, null, space);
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
