import type { ColDef, SuppressKeyboardEventParams, ValueFormatterParams } from "ag-grid-community";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { displayColumns } from "@/components/grid/displayColumns";
import { useAuth } from "@/hooks/useAuth";
import { useFileTypeText } from "@/hooks/useFileTypeText";
import { formatDate } from "@/lib/dates";
import type { DocumentRow } from "@/types";
import { FileTypeCell, FileTypeHeader, TagsCell, TextCell, TitleCell } from "./cells";
import type { ColumnId, DocumentPrefs, SortChoice } from "./prefs";
import { useCellNames, useColumnLabels } from "./useColumnText";

type Column = ColDef<DocumentRow> & { colId: ColumnId };
type Value = ValueFormatterParams<DocumentRow>;

/** Clicking a heading turns the order around; "no order" is not a step of its own. */
const NEWEST_FIRST: ColDef["sortingOrder"] = ["desc", "asc"];
const A_TO_Z: ColDef["sortingOrder"] = ["asc", "desc"];
const NUMBER_CLASS = "sp-number";
/** An icon and the padding of its cell. */
const FILE_TYPE_WIDTH = 44;

const asText = ({ value }: Value) => (value == null ? "" : String(value));
const asDate = ({ value }: Value) => formatDate(value);

/**
 * Lets Tab go from the title's cell to the eye in it, and keeps Enter and the
 * space bar for the eye: the grid would go on to the next cell and select the row.
 */
function keyBelongsToEye({ event }: SuppressKeyboardEventParams): boolean {
  const { target, key, shiftKey } = event;
  if (!(target instanceof Element)) return false;
  if (target.closest("button")) return key === "Enter" || key === " ";
  return key === "Tab" && !shiftKey;
}

/** Every column, with the text it shows and sorts by, in the default order. */
function useBaseColumns(): Column[] {
  const { i18n } = useTranslation();
  const labels = useColumnLabels();
  const { name, sortTags } = useCellNames();
  const fileTypeText = useFileTypeText();
  const { can } = useAuth();
  const canSeePaths = can("view_storagepath");
  const language = i18n.resolvedLanguage;

  return useMemo(() => {
    const column = (colId: ColumnId, def: ColDef<DocumentRow>) => ({
      colId,
      field: colId,
      headerName: labels[colId],
      valueFormatter: asText,
      sortingOrder: A_TO_Z,
      minWidth: 80,
      ...def,
    } as Column);
    const date = (colId: ColumnId) =>
      column(colId, { width: 120, valueFormatter: asDate, sortingOrder: NEWEST_FIRST });
    return displayColumns(
      [
        column("file_type", {
          field: "mime_type",
          width: FILE_TYPE_WIDTH,
          minWidth: FILE_TYPE_WIDTH,
          maxWidth: FILE_TYPE_WIDTH,
          resizable: false,
          sortable: false,
          valueFormatter: ({ value }: Value) => fileTypeText(value),
          cellRenderer: FileTypeCell,
          headerComponent: FileTypeHeader,
        }),
        column("title", {
          flex: 1,
          minWidth: 260,
          cellRenderer: TitleCell,
          suppressKeyboardEvent: keyBelongsToEye,
        }),
        column("correspondent", {
          width: 144,
          valueFormatter: ({ value }: Value) => name("correspondents", value),
          cellRenderer: TextCell,
        }),
        column("document_type", {
          width: 108,
          valueFormatter: ({ value }: Value) => name("documentTypes", value),
          cellRenderer: TextCell,
        }),
        ...(canSeePaths
          ? [
              column("storage_path", {
                width: 168,
                valueFormatter: ({ value }: Value) => name("storagePaths", value),
                cellRenderer: TextCell,
              }),
            ]
          : []),
        column("tags", {
          width: 188,
          // By the first tag, then the second, as the chips read.
          valueFormatter: ({ value }: Value) =>
            sortTags(value ?? []).map((id) => name("tags", id)).join(", "),
          cellRenderer: TagsCell,
        }),
        date("created"),
        date("added"),
        column("archive_serial_number", { width: 62, minWidth: 60, cellClass: NUMBER_CLASS }),
        column("page_count", { width: 68, minWidth: 60, cellClass: NUMBER_CLASS }),
        date("modified"),
        column("original_file_name", { width: 220, cellRenderer: TextCell }),
      ],
      language,
    ) as Column[];
  }, [labels, name, sortTags, fileTypeText, canSeePaths, language]);
}

/** The columns as the user arranged them. The preferences own order, width, visibility and sort. */
export function useDesktopColumns(prefs: DocumentPrefs, sort: SortChoice | null): Column[] {
  const base = useBaseColumns();
  const { columnOrder, columnWidths, hiddenColumns } = prefs;
  return useMemo(
    () =>
      columnOrder.flatMap((id) => {
        const column = base.find((c) => c.colId === id);
        if (!column) return [];
        const width = columnWidths[id];
        return {
          ...column,
          hide: hiddenColumns.includes(id),
          sort: sort?.column === id ? sort.direction : null,
          // `undefined` would leave the title stretching.
          ...(width !== undefined && { width, flex: null }),
        } as Column;
      }),
    [base, columnOrder, columnWidths, hiddenColumns, sort],
  );
}

/** Phones show one column with everything in it; the others are there to sort by. */
export function usePhoneColumns(sort: SortChoice | null, row: ColDef["cellRenderer"]): ColDef<DocumentRow>[] {
  const base = useBaseColumns();
  return useMemo(
    () => [
      { colId: "row", field: "title", flex: 1, cellRenderer: row, cellClass: "sp-phone-cell" },
      ...base.map((column) => ({
        ...column,
        hide: true,
        sort: sort?.column === column.colId ? sort.direction : null,
      })),
    ],
    [base, sort, row],
  );
}
