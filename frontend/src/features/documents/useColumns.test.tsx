import { renderWithProviders } from "@/test/render";
import { DEFAULT_PREFS, type DocumentPrefs } from "./prefs";
import { REFERENCE } from "./testRows";
import { useDesktopColumns } from "./useColumns";

function columnsWith(prefs: Partial<DocumentPrefs> = {}) {
  let columns: ReturnType<typeof useDesktopColumns> = [];
  function Probe() {
    columns = useDesktopColumns({ ...DEFAULT_PREFS, ...prefs }, null);
    return null;
  }
  renderWithProviders(<Probe />, { reference: REFERENCE });
  return columns;
}

it("starts with the file type: narrow, not sortable, and with its name as text", () => {
  const [first, second] = columnsWith();
  expect([first.colId, second.colId]).toEqual(["file_type", "title"]);
  expect(first).toMatchObject({ headerName: "File type", sortable: false, resizable: false, hide: false });
  const text = first.valueFormatter as (params: { value: unknown }) => string;
  expect(text({ value: "application/pdf" })).toBe("PDF document");
  expect(text({ value: "image/png" })).toBe("PNG image");
  expect(text({ value: "application/x-odd" })).toBe("application/x-odd");
  expect(text({ value: null })).toBe("Unknown file type");
});

it("can hide the file type", () => {
  expect(columnsWith({ hiddenColumns: ["file_type"] })[0].hide).toBe(true);
});
