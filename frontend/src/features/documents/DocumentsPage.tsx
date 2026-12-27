import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { visuallyHidden } from "@mui/utils";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createSelectionStore, useSelectedIds } from "@/components/grid/selection";
import { useRowGrouping } from "@/components/grid/useRowGrouping";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useUpload } from "@/features/upload/UploadProvider";
import { useAppEvent } from "@/hooks/useAppEvent";
import { useAuth, useBootstrap } from "@/hooks/useAuth";
import { usePrefs } from "@/hooks/usePrefs";
import { useReferenceData } from "@/hooks/useReferenceData";
import { useIsCompact, useIsPhone } from "@/hooks/useViewport";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { iconSize, layout, radius } from "@/theme";
import type { DocumentRow } from "@/types";
import ActiveFilters from "./ActiveFilters";
import BulkBar from "./bulk/BulkBar";
import { useBulkEdit } from "./bulk/useBulkEdit";
import DocumentGrid from "./DocumentGrid";
import { countFilters, matchesFilters, NO_FILTERS } from "./filters";
import FilterSheet from "./filters/FilterSheet";
import FilterSidebar from "./filters/FilterSidebar";
import GridSkeleton from "./GridSkeleton";
import type { ListControls } from "./listControls";
import { PhoneListContext } from "./phoneListContext";
import { phoneRowHeight } from "./phoneRowHeight";
import PhoneToolbar from "./PhoneToolbar";
import {
  AXIS_KEYS,
  DEFAULT_PREFS,
  DEFAULT_SORT,
  validatePrefs,
  type AxisKey,
  type SortChoice,
} from "./prefs";
import Toolbar from "./Toolbar";
import { useDocumentFilters } from "./useDocumentFilters";
import { useDocumentNavigation } from "./useDocumentNavigation";
import { useDocuments } from "./useDocuments";
import { useGroupAxes } from "./useGroupAxes";

/** What floats over the end of the list must not hide the last row. */
const ROOM_FOR_FAB = 88;
const ROOM_FOR_BULK_BAR = 80;

const canChangeRow = (row: DocumentRow) => row.user_can_change;

export default function DocumentsPage() {
  const { t } = useTranslation("documents");
  const { can } = useAuth();
  const { limits } = useBootstrap();
  const { openUpload } = useUpload();
  const { openDocument } = useDocumentNavigation();
  const { tags, refresh: refreshReferenceData } = useReferenceData();
  const isPhone = useIsPhone();
  const isCompact = useIsCompact();
  const [prefs, setPrefs] = usePrefs("documents", DEFAULT_PREFS, validatePrefs);
  const { params, filters, setFilters } = useDocumentFilters();

  // ── Data ───────────────────────────────────────────────────────────────
  const inboxTagIds = useMemo(() => tags.filter((x) => x.is_inbox_tag).map((x) => x.id), [tags]);
  const belongs = (row: DocumentRow): boolean | null => {
    if (filters.inbox && inboxTagIds.length === 0) return null;
    if (!matchesFilters(row, filters, inboxTagIds)) return false;
    return filters.query ? null : true;
  };
  const documents = useDocuments(params, limits.max_documents, belongs);
  const { rows, total, phase, error, stale } = documents;
  useAppEvent("documentsChanged", ({ ids, deleted }) => {
    if (deleted) {
      documents.removeRows(ids);
      // Others move up into a capped list, and into the pages still to come.
      if (documents.capped || phase !== "idle") documents.refresh();
    } else if (ids) documents.refreshRows(ids);
    else documents.refresh();
    // The counts beside tags and correspondents changed with them.
    void refreshReferenceData();
  });

  // ── Order ──────────────────────────────────────────────────────────────
  // A search starts out by relevance; an order chosen meanwhile lasts as long
  // as the search and leaves the one for browsing alone.
  const searching = filters.query !== "";
  const [searchSort, setSearchSort] = useState<SortChoice | null>(null);
  useEffect(() => {
    if (!searching) setSearchSort(null);
  }, [searching]);
  const sort = searching ? searchSort : (prefs.sort ?? DEFAULT_SORT);
  const setSort = (next: SortChoice) => (searching ? setSearchSort(next) : setPrefs({ sort: next }));

  // ── Selection ──────────────────────────────────────────────────────────
  const canBulkEdit = can("change_document") || can("delete_document");
  const [store] = useState(createSelectionStore);
  const selection = canBulkEdit ? store : null;
  const selectedIds = useSelectedIds(selection);
  const [selecting, setSelecting] = useState(false);
  const selectedList = useMemo(() => [...selectedIds], [selectedIds]);
  const endSelection = useCallback(() => {
    store.clear();
    setSelecting(false);
  }, [store]);
  const bulk = useBulkEdit();
  // Nothing may be edited that is not in the list any more.
  useEffect(() => {
    if (phase !== "idle" || stale) return;
    const listed = new Set(rows.map((row) => row.id));
    store.set([...store.get()].filter((id) => listed.has(id)));
  }, [rows, phase, stale, store]);

  // ── Grouping ───────────────────────────────────────────────────────────
  const axes = useGroupAxes(rows);
  const axis = axes.find((a) => a.key === prefs.groupBy) ?? null;
  const collapsedKeys = axis && prefs.collapsed[axis.key];
  const collapsed = useMemo(() => new Set(collapsedKeys ?? []), [collapsedKeys]);

  // The tap that ends a long press is not a tap on the row.
  const longPressed = useRef(false);
  const [gridWidth, setGridWidth] = useState(() => window.innerWidth);
  const grouping = useRowGrouping<DocumentRow>({
    rows,
    axis,
    collapsed,
    onCollapsedChange: (next) => {
      if (axis) setPrefs((p) => ({ collapsed: { ...p.collapsed, [axis.key]: [...next] } }));
    },
    selection,
    checkboxes: !isPhone,
    groupCheckboxes: !isPhone || selecting,
    isSelectable: canChangeRow,
    headerHeight: isPhone ? layout.touchTarget : layout.gridGroupHeaderHeight,
    rowHeight: isPhone ? (row) => phoneRowHeight(row, gridWidth) : layout.gridRowHeight,
    onActivate: (row) => {
      if (longPressed.current) longPressed.current = false;
      else if (!isPhone || !selecting) openDocument(row.id);
      else if (canChangeRow(row)) store.toggle([row.id], !store.get().has(row.id));
    },
  });
  const { api } = grouping;
  useEffect(() => {
    if (isPhone && api && !api.isDestroyed()) api.resetRowHeights();
  }, [api, isPhone, gridWidth]);

  const phoneList = useMemo(
    () => ({
      selecting,
      selection,
      startSelecting: (row: DocumentRow) => {
        if (!selection || !canChangeRow(row)) return;
        longPressed.current = true;
        navigator.vibrate?.(10);
        setSelecting(true);
        selection.toggle([row.id], true);
      },
    }),
    [selecting, selection],
  );

  // ── Controls ───────────────────────────────────────────────────────────
  const sidebarOpen = prefs.sidebarOpen ?? !isCompact;
  const narrow = useMediaQuery(sidebarOpen ? "(max-width: 1279.95px)" : "(max-width: 959.95px)", {
    noSsr: true,
  });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const filterCount = countFilters(filters);

  let countText = "";
  // The rows of other filters are not what an error is about.
  if (total !== null && !(error && stale)) {
    countText =
      rows.length < total
        ? t("list.loaded", { loaded: rows.length.toLocaleString(), total: total.toLocaleString() })
        : t("list.count", { count: total });
  }
  const controls: ListControls = {
    search: filters.query,
    onSearchChange: (query) => setFilters({ ...filters, query }),
    axes,
    groupBy: axis?.key ?? null,
    onGroupByChange: (key) => setPrefs({ groupBy: AXIS_KEYS.find((k): k is AxisKey => k === key) ?? null }),
    onExpandAll: grouping.expandAll,
    onCollapseAll: grouping.collapseAll,
    sort,
    relevance: !searching ? null : searchSort ? "available" : "active",
    onSortByRelevance: () => setSearchSort(null),
    onRefresh: documents.refresh,
    countText,
  };
  const panel = {
    filters,
    onChange: setFilters,
    openSections: prefs.openSections,
    onOpenSectionsChange: (openSections: typeof prefs.openSections) => setPrefs({ openSections }),
  };
  const { columnOrder, hiddenColumns, columnWidths } = DEFAULT_PREFS;
  const columnsChanged =
    prefs.columnOrder.join() !== columnOrder.join() ||
    [...prefs.hiddenColumns].sort().join() !== [...hiddenColumns].sort().join() ||
    Object.keys(prefs.columnWidths).length > 0;

  // ── Content ────────────────────────────────────────────────────────────
  const showsRows = rows.length > 0 && !(error && stale);
  const bulkBar = (isPhone && selecting) || selectedList.length > 0;

  const content = () => {
    if (showsRows) {
      return (
        <Box
          sx={{
            height: "100%",
            opacity: stale ? 0.55 : 1,
            transition: "opacity 150ms",
          }}
          aria-busy={stale}
        >
          <DocumentGrid
            grouping={grouping}
            phone={isPhone}
            sort={sort}
            onSortChange={setSort}
            prefs={prefs}
            onPrefsChange={setPrefs}
            scrollKey={`${documents.resultKey}|${axis?.key}|${sort?.column} ${sort?.direction}`}
            paddingBottom={
              isPhone
                ? can("add_document") && !bulkBar ? ROOM_FOR_FAB : 0
                : bulkBar ? ROOM_FOR_BULK_BAR : 0
            }
            onWidthChange={setGridWidth}
          />
        </Box>
      );
    }
    if (error) return <ErrorState error={error} onRetry={documents.retry} />;
    if (phase !== "idle") return <GridSkeleton phone={isPhone} />;
    if (filterCount > 0 || searching) {
      return (
        <EmptyState
          icon="search_off"
          title={t("empty.noMatchTitle")}
          hint={t("empty.noMatchHint")}
          action={
            <Button variant="outlined" onClick={() => setFilters(NO_FILTERS)}>
              {t("empty.clear")}
            </Button>
          }
        />
      );
    }
    const mayUpload = can("add_document");
    return (
      <EmptyState
        icon="folder_open"
        title={t("empty.archiveTitle")}
        hint={mayUpload ? t("empty.archiveHint") : t("empty.archiveHintReadOnly")}
        action={
          mayUpload && (
            <Button
              variant="contained"
              onClick={() => openUpload()}
              startIcon={<MaterialSymbol icon="upload" size={iconSize.sm} />}
            >
              {t("common:nav.uploadDocuments")}
            </Button>
          )
        }
      />
    );
  };

  const notices = (
    <>
      {error && showsRows && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={documents.retry}>
              {t("common:actions.retry")}
            </Button>
          }
        >
          {t("list.incomplete")} {apiErrorMessage(error, t)}
        </Alert>
      )}
      {documents.capped && dismissedFor !== params && (
        <Alert severity="info" onClose={() => setDismissedFor(params)} closeText={t("common:actions.close")}>
          {t("list.capped", { max: rows.length.toLocaleString() })}
        </Alert>
      )}
    </>
  );

  const surface = (
    <Box
      sx={{
        position: "relative",
        flex: 1,
        minHeight: 0,
        overflow: "hidden",
        bgcolor: "background.paper",
        border: { sm: 1 },
        borderTop: { xs: 1 },
        borderColor: { xs: "divider", sm: "divider" },
        borderRadius: { sm: `${radius.surface}px` },
      }}
      onPointerDownCapture={() => {
        longPressed.current = false;
      }}
    >
      {phase !== "idle" && rows.length > 0 && (
        <LinearProgress
          aria-label={t("common:states.loading")}
          variant={phase === "appending" && total ? "determinate" : "indeterminate"}
          value={total ? (100 * rows.length) / Math.min(total, limits.max_documents) : 0}
          sx={{ position: "absolute", top: 0, left: 0, right: 0, height: 2, zIndex: 4 }}
        />
      )}
      {content()}
      {!isPhone && bulkBar && <BulkBar ids={selectedList} bulk={bulk} onClear={endSelection} />}
    </Box>
  );

  const heading = (
    <Typography component="h1" sx={visuallyHidden}>
      {t("common:nav.documents")}
    </Typography>
  );

  if (isPhone) {
    return (
      <PhoneListContext.Provider value={phoneList}>
        <Box sx={{ display: "flex", flexDirection: "column", height: "100%", position: "relative" }}>
          {heading}
          <Box sx={{ px: 2, pt: 1.5, pb: 1, display: "flex", flexDirection: "column" }}>
            <PhoneToolbar
              {...controls}
              filterCount={filterCount}
              onOpenFilters={() => setFiltersOpen(true)}
              onSortChange={setSort}
              onSelect={canBulkEdit ? () => setSelecting(true) : undefined}
            />
            <ActiveFilters filters={filters} onChange={setFilters} />
            {notices}
          </Box>
          {surface}
          {bulkBar && <BulkBar ids={selectedList} bulk={bulk} onClear={endSelection} />}
          <FilterSheet
            {...panel}
            open={filtersOpen}
            onClose={() => setFiltersOpen(false)}
            total={stale ? null : total}
          />
        </Box>
      </PhoneListContext.Provider>
    );
  }
  return (
    <Box sx={{ display: "flex", height: "100%" }}>
      {heading}
      <FilterSidebar
        {...panel}
        open={sidebarOpen}
        onOpenChange={(open) => setPrefs({ sidebarOpen: open })}
      />
      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          gap: 1.25,
          px: 2,
          pt: 1.375,
          pb: 2,
        }}
      >
        <Toolbar
          {...controls}
          compact={narrow}
          columns={{
            order: prefs.columnOrder,
            hidden: prefs.hiddenColumns,
            onHiddenChange: (hidden) => setPrefs({ hiddenColumns: hidden }),
            onReset: columnsChanged
              ? () => setPrefs({ columnOrder, hiddenColumns, columnWidths })
              : null,
          }}
        />
        <ActiveFilters filters={filters} onChange={setFilters} />
        {notices}
        {surface}
      </Box>
    </Box>
  );
}
