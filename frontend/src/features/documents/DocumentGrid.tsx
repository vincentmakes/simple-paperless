import Box from "@mui/material/Box";
import type {
  CellMouseOverEvent,
  ColumnResizedEvent,
  DragStoppedEvent,
  GridApi,
  GridSizeChangedEvent,
  SortChangedEvent,
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useContext, useEffect, useMemo, useRef } from "react";
import {
  CELL,
  CELL_CONTENT,
  FOCUSED_CELL,
  HEADER,
  HEADER_TEXT,
  HOVERED_ROW,
  ROW,
  ROW_PARTS,
  SCROLL_BAR_CONTENT,
  SCROLLER,
} from "@/components/grid/agGridDom";
import { GroupHeaderContext } from "@/components/grid/groupHeaderContext";
import { useGridLocaleText } from "@/components/grid/useGridLocaleText";
import type { useRowGrouping } from "@/components/grid/useRowGrouping";
import { useThemeMode } from "@/hooks/useThemeMode";
import { gridThemes } from "@/lib/agGridSetup";
import { washOn } from "@/lib/color";
import type { DocumentRow } from "@/types";
import { isNearEnd } from "./nearEnd";
import PhoneRow from "./PhoneRow";
import { COLUMN_IDS, MAX_COLUMN_WIDTH, type ColumnId, type DocumentPrefs, type SortChoice } from "./prefs";
import { PreviewContext } from "./previewContext";
import { useDesktopColumns, usePhoneColumns } from "./useColumns";
import { hasThumbnails, placeFor, useThumbnailPreview } from "./useThumbnailPreview";
import { useTitleSpace } from "./useTitleSpace";

export interface DocumentGridProps {
  grouping: ReturnType<typeof useRowGrouping<DocumentRow>>;
  phone: boolean;
  /** `null`: keep the order the rows came in. */
  sort: SortChoice | null;
  onSortChange: (sort: SortChoice) => void;
  /** The rows are in the server's order, which the grid must not change. */
  serverSorted: boolean;
  /** Whether the list has the column with "Remove from inbox"; phones never do. */
  inboxColumn: boolean;
  /** The last rows are on screen or not far below. Reported more than once. */
  onNearEnd?: () => void;
  prefs: DocumentPrefs;
  onPrefsChange: (patch: Partial<DocumentPrefs>) => void;
  /** Another value starts at the top; the same rows refreshed do not. */
  scrollKey: string;
  /** Room after the last row for what floats over the list. */
  paddingBottom: number;
  /** The phone's rows need their width to know their height. */
  onWidthChange: (width: number) => void;
}

const isColumnId = (id: string): id is ColumnId => (COLUMN_IDS as readonly string[]).includes(id);

const PRESSED_EYE = 'button[aria-pressed="true"]';
/** The grid takes cells that are out of sight sideways out of the page, the one with the eye too. The inbox column stays. */
const PREVIEWED_ROW = `& ${ROW}:has(${PRESSED_EYE}, [data-previewed])`;

/**
 * `lockPinned`: a header that is dragged to the edge, or onto the inbox column, would be pinned there.
 * Nothing stores that and nothing in the app takes it back.
 */
const defaultColDef = { filter: false, resizable: true, sortable: true, lockPinned: true } as const;

/** The documents in AG Grid: columns on wide screens, one composite row on phones. */
export default function DocumentGrid(props: DocumentGridProps) {
  const { grouping, phone, sort, serverSorted, inboxColumn, prefs, scrollKey, paddingBottom } = props;
  const { mode } = useThemeMode();
  const { api } = grouping;
  const box = useRef<HTMLDivElement>(null);
  const { hold, onPointerDown, ...titleSpace } = useTitleSpace(box, api, prefs, grouping.gridProps.rowSelection?.checkboxes ?? false);
  const desktopColumns = useDesktopColumns(prefs, sort, serverSorted, titleSpace, inboxColumn);
  const phoneColumns = usePhoneColumns(sort, serverSorted, PhoneRow);
  const columnDefs = phone ? phoneColumns : desktopColumns;
  const localeText = useGridLocaleText();
  const { show, move, hide, preview } = useThumbnailPreview();

  const { shownId } = useContext(PreviewContext);
  // Another row may be under the mouse now.
  const { rowData } = grouping.gridProps;
  useEffect(() => hide(), [rowData, shownId, hide]);

  const clickedAt = useRef(-Infinity);
  const latest = useRef({ ...props, hold, shownId });
  useEffect(() => {
    latest.current = { ...props, hold, shownId };
  });

  // Names can arrive after the rows; the sort goes by them.
  useEffect(() => {
    if (api && !api.isDestroyed()) api.refreshClientSideRowModel("sort");
  }, [api, columnDefs]);

  const shownKey = useRef(scrollKey);
  useEffect(() => {
    if (!api || shownKey.current === scrollKey) return;
    shownKey.current = scrollKey;
    if (api.getDisplayedRowCount() > 0) api.ensureIndexVisible(0, "top");
  }, [api, scrollKey]);

  const { reportEnd, ...endHandlers } = useMemo(() => {
    const reportEnd = (api: GridApi) => {
      const { onNearEnd } = latest.current;
      if (onNearEnd && isNearEnd(api.getLastDisplayedRowIndex(), api.getDisplayedRowCount())) onNearEnd();
    };
    const report = ({ api }: { api: GridApi }) => reportEnd(api);
    return { reportEnd, onViewportChanged: report, onBodyScrollEnd: report };
  }, []);
  // A page may not fill a tall screen, and then nobody can scroll.
  useEffect(() => {
    if (api && !api.isDestroyed()) reportEnd(api);
  }, [api, rowData, reportEnd]);

  const handlers = useMemo(
    () => ({
      onSortChanged: ({ api, source }: SortChangedEvent) => {
        if (source !== "uiColumnSorted") return;
        const column = api.getColumnState().find((c) => c.sort);
        if (column && isColumnId(column.colId)) {
          latest.current.onSortChange({ column: column.colId, direction: column.sort! });
        }
      },
      onColumnResized: ({ api, finished, source, columns, flexColumns }: ColumnResizedEvent) => {
        if (!finished || !["uiColumnResized", "autosizeColumns"].includes(source)) return;
        // The title only took up the slack.
        const sized = (columns ?? []).filter((column) => !flexColumns?.includes(column) && isColumnId(column.getColId()));
        const widths = sized.map((column) => [
          column.getColId(),
          Math.min(Math.round(column.getActualWidth()), MAX_COLUMN_WIDTH),
        ]);
        const { prefs, onPrefsChange, hold } = latest.current;
        const columnWidths = { ...prefs.columnWidths, ...Object.fromEntries(widths) };
        hold(api.getColumn("title")!.getActualWidth(), columnWidths);
        onPrefsChange({ columnWidths });
      },
      onDragStopped: ({ api }: DragStoppedEvent) => {
        const order = api.getAllGridColumns().map((column) => column.getColId()).filter(isColumnId);
        const { prefs, onPrefsChange } = latest.current;
        if (order.join() !== prefs.columnOrder.join()) onPrefsChange({ columnOrder: order });
      },
      onGridSizeChanged: ({ clientWidth }: GridSizeChangedEvent) =>
        latest.current.onWidthChange(clientWidth),
      onCellMouseOver: ({ column, data, event }: CellMouseOverEvent<DocumentRow>) => {
        if (column.getColId() !== "title" || !data || !(event instanceof MouseEvent)) return;
        // The grid reports a little late, maybe after a click that came next.
        if (event.timeStamp > clickedAt.current && hasThumbnails(latest.current.shownId)) show(data, placeFor(event));
      },
      onCellMouseOut: hide,
      onBodyScroll: hide,
    }),
    [show, hide],
  );

  return (
    <GroupHeaderContext.Provider value={grouping.headerActions}>
      <Box
        ref={box}
        onPointerDownCapture={onPointerDown}
        // It stays away until the mouse has left the cell: the grid reports each cell once.
        onClick={({ timeStamp }) => {
          clickedAt.current = timeStamp;
          hide();
        }}
        onMouseOver={(event) => move(placeFor(event.nativeEvent))}
        sx={[
          ({ palette }) => ({
            height: "100%",
            [`& ${ROW}`]: { cursor: "pointer" },
            // A click is no reason for a ring around the cell; the keyboard is.
            [`& ${CELL}${FOCUSED_CELL}:not(:focus-visible)::before`]: { borderColor: "transparent" },
            // The grid draws the ring, and would have a second one around it from the theme.
            [`& :where(${CELL}):focus-visible`]: { outline: "none" },
            "& .sp-number": { fontVariantNumeric: "tabular-nums", color: "text.secondary" },
            // The ring of a heading with the focus is wider than the header, and would go over the first row.
            [`& ${HEADER}`]: { overflow: "clip" },
            [`& ${HEADER_TEXT}`]: { letterSpacing: "0.01em" },
            [`& ${CELL}.sp-phone-cell`]: { p: 0, border: 0, lineHeight: "inherit", whiteSpace: "normal" },
            [`& .sp-phone-cell ${CELL_CONTENT}`]: { height: "100%" },
            [`& ${SCROLLER}`]: { pb: `${paddingBottom}px`, overscrollBehavior: "contain" },
            // The grid sizes its own scroll bar by the rows alone.
            [`& ${SCROLL_BAR_CONTENT}`]: { boxSizing: "content-box", pb: `${paddingBottom}px` },
            // The document in the preview, in each group it is in. The bar tells it
            // from a selected row, whose tint is much the same.
            [PREVIEWED_ROW]: { backgroundColor: washOn(palette.primary.main, palette.mode) },
            [`& ${ROW}:has(${PRESSED_EYE})::after`]: {
              content: '""',
              position: "absolute",
              insetBlock: 0,
              insetInlineStart: 0,
              width: 3,
              bgcolor: "primary.main",
              pointerEvents: "none",
            },
            // The grid paints hovering as an opaque layer over the row.
            [`${PREVIEWED_ROW}${HOVERED_ROW} ${ROW_PARTS}::before`]: { backgroundColor: "transparent" },
          }),
          grouping.sx,
        ]}
      >
        <AgGridReact<DocumentRow>
          // Phone and desktop differ in rows and columns: start over.
          key={phone ? "phone" : "desktop"}
          theme={gridThemes[mode]}
          localeText={localeText}
          {...grouping.gridProps}
          {...(phone ? {} : handlers)}
          {...endHandlers}
          onGridSizeChanged={handlers.onGridSizeChanged}
          columnDefs={columnDefs}
          defaultColDef={defaultColDef}
          headerHeight={phone ? 0 : undefined}
          suppressMultiSort
          suppressDragLeaveHidesColumns
          suppressNoRowsOverlay
          suppressCellFocus={phone}
          suppressContextMenu
          animateRows={false}
        />
        {grouping.stickyBars}
        {preview}
      </Box>
    </GroupHeaderContext.Provider>
  );
}
