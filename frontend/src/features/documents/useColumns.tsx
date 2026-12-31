import type { ColDef, SuppressKeyboardEventParams, ValueFormatterParams } from "ag-grid-community";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { displayColumns } from "@/components/grid/displayColumns";
import { useAuth } from "@/hooks/useAuth";
import { useFileTypeText } from "@/hooks/useFileTypeText";
import { formatDate } from "@/lib/dates";
import type { DocumentRow } from "@/types";
import { FileTypeCell, FileTypeHeader, InboxCell, InboxHeader, TagsCell, TextCell, TitleCell } from "./cells";
import { dateColumnWidth } from "./dateColumnWidth";
import { INBOX_COLUMN } from "./inbox";
import { MAX_COLUMN_WIDTH, type ColumnId, type DocumentPrefs, type SortChoice } from "./prefs";
import { canServerSort } from "./views/viewOrder";
import { useCellNames, useColumnLabels } from "./useColumnText";

type Column = ColDef<DocumentRow> & { colId: ColumnId };
type Value = ValueFormatterParams<DocumentRow>;

/** Clicking a heading turns the order around; "no order" is not a step of its own. */
const NEWEST_FIRST: ColDef["sortingOrder"] = ["desc", "asc"];
const A_TO_Z: ColDef["sortingOrder"] = ["asc", "desc"];
const NUMBER_CLASS = "sp-number";
/** An icon and the padding of its cell. */
const ICON_COLUMN_WIDTH = 44;
/** What the title gets without a width of its own, however little room there is. */
const TITLE_ROOM = 260;
/** The user may make it narrower than that, by its own edge. */
const TITLE_MIN_WIDTH = 120;

const asText = ({ value }: Value) => (value == null ? "" : String(value));
const asDate = ({ value }: Value) => formatDate(value);

/**
 * Lets Tab go from a cell to the button in it, and keeps Enter and the space bar for
 * the button: the grid would go on to the next cell and select the row.
 */
export function keyBelongsToButton({ event }: SuppressKeyboardEventParams): boolean {
  const { target, key, shiftKey } = event;
  if (!(target instanceof Element)) return false;
  if (target.closest("button")) return key === "Enter" || key === " ";
  return key === "Tab" && !shiftKey && target.querySelector("button") !== null;
}

/**
 * A column of a list that the server has sorted. Its heading shows the order, but the grid must
 * not sort again: its rules differ, and rows would jump whenever a page is added. Rows that
 * compare as equal stay in the order they came in.
 */
const inServerOrder = (column: Column): Column =>
  canServerSort(column.colId) ? { ...column, comparator: () => 0 } : { ...column, sortable: false };

/** Every column, with the text it shows and sorts by, in the default order. */
function useBaseColumns(serverSorted: boolean): Column[] {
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
      maxWidth: MAX_COLUMN_WIDTH,
      ...def,
    } as Column);
    const dateWidth = dateColumnWidth();
    const date = (colId: ColumnId) =>
      column(colId, { width: dateWidth, valueFormatter: asDate, sortingOrder: NEWEST_FIRST });
    const columns = displayColumns(
      [
        column("file_type", {
          field: "mime_type",
          width: ICON_COLUMN_WIDTH,
          minWidth: ICON_COLUMN_WIDTH,
          sortable: false,
          valueFormatter: ({ value }: Value) => fileTypeText(value),
          cellRenderer: FileTypeCell,
          headerComponent: FileTypeHeader,
        }),
        column("title", {
          minWidth: TITLE_MIN_WIDTH,
          // On a very wide screen the rest of the grid may be more than a column can be dragged to.
          maxWidth: undefined,
          cellRenderer: TitleCell,
          suppressKeyboardEvent: keyBelongsToButton,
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
    return serverSorted ? columns.map(inServerOrder) : columns;
  }, [labels, name, sortTags, fileTypeText, canSeePaths, language, serverSorted]);
}

/**
 * "Remove from inbox" in each row, at the right edge whatever the width of the others. The filter
 * alone decides whether it is there, so it is not one of `COLUMN_IDS`: it cannot be hidden, moved,
 * resized or sorted by, and nothing about it is stored.
 */
function useInboxColumn(): ColDef<DocumentRow> {
  const { t } = useTranslation("documents");
  return useMemo(
    () => ({
      colId: INBOX_COLUMN,
      headerName: t("columns.removeFromInbox"),
      headerComponent: InboxHeader,
      cellRenderer: InboxCell,
      pinned: "right",
      lockPinned: true,
      lockPosition: "right",
      suppressMovable: true,
      resizable: false,
      sortable: false,
      width: ICON_COLUMN_WIDTH,
      suppressKeyboardEvent: keyBelongsToButton,
    }),
    [t],
  );
}

/** What the title has to go by as long as the user has not given it a width. */
export interface TitleSpace {
  /** Pixels for all columns of documents; `null`: not measured yet. */
  room: number | null;
  /** Keep the title at this width, see `useTitleSpace`. */
  held: number | null;
  /** The user has the title's own edge, not that of another column. */
  grabbed: boolean;
}

/**
 * The columns as the user arranged them. The preferences own order, width, visibility and sort.
 *
 * The title stretches. The grid has one minimum for that and for dragging, and the title needs
 * two: so it only stretches where that gives it `TITLE_ROOM`, and else has exactly this width.
 * While it stretches, only its own edge makes it narrower than that, not one that pushes it.
 *
 * The inbox column needs no place in that sum: it is pinned, so `room` is measured beside it.
 */
export function useDesktopColumns(
  prefs: DocumentPrefs,
  sort: SortChoice | null,
  serverSorted: boolean,
  { room, held, grabbed }: TitleSpace,
  withInbox: boolean,
): ColDef<DocumentRow>[] {
  const inboxColumn = useInboxColumn();
  const base = useBaseColumns(serverSorted);
  const { columnOrder, columnWidths, hiddenColumns } = prefs;
  const others = base
    .filter(({ colId }) => colId !== "title" && !hiddenColumns.includes(colId))
    .reduce((sum, { colId, width, minWidth }) => sum + Math.max(columnWidths[colId] ?? width!, minWidth!), 0);
  const stretches = held === null && (room === null || room - others >= TITLE_ROOM);
  const arranged = useMemo(
    () =>
      columnOrder.flatMap((id) => {
        const column = base.find((c) => c.colId === id);
        if (!column) return [];
        const width = columnWidths[id];
        const title = stretches
          ? { flex: 1, minWidth: grabbed ? TITLE_MIN_WIDTH : TITLE_ROOM }
          : { width: held ?? TITLE_ROOM, flex: null };
        return {
          ...column,
          ...(id === "title" && title),
          hide: hiddenColumns.includes(id),
          sort: sort?.column === id ? sort.direction : null,
          // `undefined` would leave the title stretching.
          ...(width !== undefined && { width, flex: null, minWidth: column.minWidth }),
        } as Column;
      }),
    [base, columnOrder, columnWidths, hiddenColumns, sort, grabbed, stretches, held],
  );
  return useMemo(() => (withInbox ? [...arranged, inboxColumn] : arranged), [arranged, withInbox, inboxColumn]);
}

/** Phones show one column with everything in it; the others are there to sort by. */
export function usePhoneColumns(
  sort: SortChoice | null,
  serverSorted: boolean,
  row: ColDef["cellRenderer"],
): ColDef<DocumentRow>[] {
  const base = useBaseColumns(serverSorted);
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
