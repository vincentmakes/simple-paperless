import Box from "@mui/material/Box";
import type {
  CellMouseOverEvent,
  ColumnResizedEvent,
  DragStoppedEvent,
  GridSizeChangedEvent,
  SortChangedEvent,
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useEffect, useMemo, useRef } from "react";
import { GroupHeaderContext } from "@/components/grid/groupHeaderContext";
import { useGridLocaleText } from "@/components/grid/useGridLocaleText";
import type { useRowGrouping } from "@/components/grid/useRowGrouping";
import { useThemeMode } from "@/hooks/useThemeMode";
import { gridThemes } from "@/lib/agGridSetup";
import type { DocumentRow } from "@/types";
import PhoneRow from "./PhoneRow";
import { COLUMN_IDS, type ColumnId, type DocumentPrefs, type SortChoice } from "./prefs";
import { useDesktopColumns, usePhoneColumns } from "./useColumns";
import { useThumbnailPreview } from "./useThumbnailPreview";

export interface DocumentGridProps {
  grouping: ReturnType<typeof useRowGrouping<DocumentRow>>;
  phone: boolean;
  /** `null`: keep the order the rows came in. */
  sort: SortChoice | null;
  onSortChange: (sort: SortChoice) => void;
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

const defaultColDef = { filter: false, resizable: true, sortable: true } as const;

/** The documents in AG Grid: columns on wide screens, one composite row on phones. */
export default function DocumentGrid(props: DocumentGridProps) {
  const { grouping, phone, sort, prefs, scrollKey, paddingBottom } = props;
  const { mode } = useThemeMode();
  const { api } = grouping;
  const desktopColumns = useDesktopColumns(prefs, sort);
  const phoneColumns = usePhoneColumns(sort, PhoneRow);
  const columnDefs = phone ? phoneColumns : desktopColumns;
  const localeText = useGridLocaleText();
  const { show, hide, preview } = useThumbnailPreview();

  // Another row may be under the mouse now.
  const { rowData } = grouping.gridProps;
  useEffect(() => hide(), [rowData, hide]);

  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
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

  const handlers = useMemo(
    () => ({
      onSortChanged: ({ api, source }: SortChangedEvent) => {
        if (source !== "uiColumnSorted") return;
        const column = api.getColumnState().find((c) => c.sort);
        if (column && isColumnId(column.colId)) {
          latest.current.onSortChange({ column: column.colId, direction: column.sort! });
        }
      },
      onColumnResized: ({ finished, source, columns, flexColumns }: ColumnResizedEvent) => {
        if (!finished || !["uiColumnResized", "autosizeColumns"].includes(source)) return;
        // The title only took up the slack.
        const sized = (columns ?? []).filter((column) => !flexColumns?.includes(column));
        const widths = sized.map((column) => [column.getColId(), Math.round(column.getActualWidth())]);
        const { prefs, onPrefsChange } = latest.current;
        onPrefsChange({ columnWidths: { ...prefs.columnWidths, ...Object.fromEntries(widths) } });
      },
      onDragStopped: ({ api }: DragStoppedEvent) => {
        const order = api.getAllGridColumns().map((column) => column.getColId()).filter(isColumnId);
        const { prefs, onPrefsChange } = latest.current;
        if (order.join() !== prefs.columnOrder.join()) onPrefsChange({ columnOrder: order });
      },
      onGridSizeChanged: ({ clientWidth }: GridSizeChangedEvent) =>
        latest.current.onWidthChange(clientWidth),
      onCellMouseOver: ({ column, data, event }: CellMouseOverEvent<DocumentRow>) => {
        if (column.getColId() === "title" && data && event instanceof MouseEvent) {
          show(data.id, event.clientX, event.clientY);
        }
      },
      onCellMouseOut: hide,
      onBodyScroll: hide,
    }),
    [show, hide],
  );

  return (
    <GroupHeaderContext.Provider value={grouping.headerActions}>
      <Box
        onClick={hide}
        sx={[
          {
            height: "100%",
            "& .ag-row": { cursor: "pointer" },
            // A click is no reason for a ring around the cell; the keyboard is.
            "& .ag-cell.ag-cell-focus:not(:focus-visible)": { borderColor: "transparent" },
            "& .sp-number": { fontVariantNumeric: "tabular-nums", color: "text.secondary" },
            "& .ag-header-cell-text": { letterSpacing: "0.01em" },
            "& .ag-cell.sp-phone-cell": { p: 0, border: 0, lineHeight: "inherit", whiteSpace: "normal" },
            "& .sp-phone-cell .ag-cell-wrapper, & .sp-phone-cell .ag-cell-value": { height: "100%" },
            "& .ag-body-viewport": { pb: `${paddingBottom}px`, overscrollBehavior: "contain" },
          },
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
