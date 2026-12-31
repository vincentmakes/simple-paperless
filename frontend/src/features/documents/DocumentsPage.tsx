import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import { visuallyHidden } from "@mui/utils";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AxisNesting } from "@/components/grid/GroupByMenu";
import type { GroupedRow } from "@/components/grid/rowGrouping";
import { bringIntoView, displayedNode, instanceOf, positionOf } from "@/components/grid/rowNeighbours";
import { createSelectionStore, useSelectedIds } from "@/components/grid/selection";
import { useRowGrouping } from "@/components/grid/useRowGrouping";
import { useRowNeighbours } from "@/components/grid/useRowNeighbours";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import MaterialSymbol from "@/components/MaterialSymbol";
import PullToRefresh from "@/components/PullToRefresh";
import { useUpload } from "@/features/upload/UploadProvider";
import { useAppEvent } from "@/hooks/useAppEvent";
import { useAuth, useBootstrap } from "@/hooks/useAuth";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useOnReturn } from "@/hooks/useOnReturn";
import { usePrefs } from "@/hooks/usePrefs";
import { useLookUpDocuments, useReferenceData } from "@/hooks/useReferenceData";
import { useInboxTagIds, useTagTree } from "@/hooks/useTagTree";
import { useIsCompact, useIsPhone } from "@/hooks/useViewport";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { isInInbox } from "@/lib/tagTree";
import { iconSize, layout, radius } from "@/theme";
import type { DocumentRow } from "@/types";
import ActiveFilters from "./ActiveFilters";
import { barWidths } from "./bulk/barWidths";
import BulkBar from "./bulk/BulkBar";
import { useBulkEdit } from "./bulk/useBulkEdit";
import DocumentGrid from "./DocumentGrid";
import { clearFilters, countFilters, filtersOnInbox, matchesFilters, NO_FILTERS } from "./filters";
import FilterSheet from "./filters/FilterSheet";
import FilterSidebar from "./filters/FilterSidebar";
import GridSkeleton from "./GridSkeleton";
import { canLeaveInbox } from "./inbox";
import type { ListControls } from "./listControls";
import { PhoneListContext } from "./phoneListContext";
import { phoneRowHeight } from "./phoneRowHeight";
import PhoneToolbar from "./PhoneToolbar";
import { PreviewContext } from "./previewContext";
import PreviewPanel from "./PreviewPanel";
import {
  AXIS_KEYS,
  columnsChanged,
  DEFAULT_PREFS,
  DEFAULT_SORT,
  PREFS_KEY,
  storesInvalidGroupKeys,
  validatePrefs,
  type AxisKey,
  type SidebarTab,
} from "./prefs";
import { RowActionsContext, type RowActions } from "./rowActionsContext";
import Toolbar from "./Toolbar";
import { useColumnLabels } from "./useColumnText";
import { useDefaultView } from "./useDefaultView";
import { useDocumentFilters } from "./useDocumentFilters";
import { useDocumentNavigation } from "./useDocumentNavigation";
import { useDocuments, type RefreshOptions } from "./useDocuments";
import { canGroupBy, useGroupAxes } from "./useGroupAxes";
import { useInboxColumnFocus } from "./useInboxColumnFocus";
import { useListOrder } from "./useListOrder";
import { useNextDocument } from "./useNextDocument";
import { useRemoveFromInbox } from "./useRemoveFromInbox";
import { useSavedViews } from "./views/useSavedViews";
import { useViewActions } from "./views/useViewActions";
import { toOrdering } from "./views/viewOrder";
import ViewsPanel from "./views/ViewsPanel";

/** What floats over the end of the list must not hide the last row. */
const ROOM_FOR_FAB = 88;
const ROOM_FOR_BULK_BAR = 80;
/** Between the list and the edges of the window, which is where the preview starts. */
const GUTTER = 16;

interface Previewed {
  row: DocumentRow;
  rowId: string;
  /** The order of the list in which it had this `rowId`. */
  order: string;
  /** The filters under which the panel had news of it, from an edit or from the server. */
  editedIn?: string;
  /** The order of the list in which it was changed, see `useRowNeighbours`. */
  movedIn?: string;
  /**
   * The documents that have left the inbox in the panel before it went on to this one, for as long as their
   * rows do not say so. Shown in any other way, a document has none.
   */
  through?: readonly number[];
}

const canChangeRow = (row: DocumentRow) => row.user_can_change;

export default function DocumentsPage() {
  const { t } = useTranslation("documents");
  const { can } = useAuth();
  const { limits } = useBootstrap();
  const { openUpload } = useUpload();
  const { openId, openDocument } = useDocumentNavigation();
  const { refresh: refreshReferenceData, refreshIfStale } = useReferenceData();
  const { nested } = useTagTree();
  const columnLabels = useColumnLabels();
  const isPhone = useIsPhone();
  const isCompact = useIsCompact();
  const [prefs, setPrefs] = usePrefs(PREFS_KEY, DEFAULT_PREFS, validatePrefs);
  // Only what is written leaves the browser, and what was loaded is without them already.
  useEffect(() => {
    if (storesInvalidGroupKeys()) setPrefs({});
  }, [setPrefs]);
  const address = useDocumentFilters();
  const { params, filters, viewId, setFilters } = address;
  const savedViews = useSavedViews();
  const activeView = savedViews.views?.find(({ id }) => id === viewId) ?? null;

  // ── Order ──────────────────────────────────────────────────────────────
  const searching = filters.query !== "";
  const order = useListOrder(activeView, searching, prefs.sort, (sort) => setPrefs({ sort }));
  const { sort, setSort } = order;

  // ── Views ──────────────────────────────────────────────────────────────
  const viewActions = useViewActions({
    list: savedViews,
    address,
    active: activeView,
    order,
    prefs,
    onPrefsChange: setPrefs,
  });
  const hold = useDefaultView(
    params === "" && viewId === null && openId === null,
    savedViews,
    viewActions.start,
  );

  // ── Data ───────────────────────────────────────────────────────────────
  const inboxTagIds = useInboxTagIds();
  const belongs = (row: DocumentRow): boolean | null => {
    if (filters.inbox && inboxTagIds.length === 0) return null;
    if (!matchesFilters(row, filters, inboxTagIds)) return false;
    return filters.query ? null : true;
  };
  const ordering = toOrdering(sort);
  const documents = useDocuments(
    params,
    {
      max: limits.max_documents,
      ordering,
      whole: prefs.groupBy !== null && canGroupBy(prefs.groupBy, can),
      hold,
    },
    belongs,
  );
  const { rows, total, phase, error, stale, long } = documents;
  // The choice stays: a shorter list can have that order.
  const unavailableSort = long && ordering === null ? sort : null;
  useLookUpDocuments(rows);
  useAppEvent("documentsChanged", ({ ids, deleted }) => {
    if (deleted) {
      if (preview && ids.includes(preview.row.id)) setPreview(null);
      documents.removeRows(ids);
      // Others move up into a capped list, and from the pages still to come.
      if (documents.capped || documents.hasMore || phase !== "idle") documents.refresh();
    } else if (ids) {
      setPreview((shown) => (shown && ids.includes(shown.row.id) ? { ...shown, movedIn: listOrder } : shown));
      documents.refreshRows(ids);
    } else documents.refresh();
  });
  // New filters bring rows as they are now, so the counts beside the filters must not be from this
  // morning. Not for the first ones: whoever provides the counts has just loaded them.
  const countedFor = useRef(params);
  useEffect(() => {
    if (countedFor.current === params) return;
    countedFor.current = params;
    refreshIfStale();
  }, [params, refreshIfStale]);
  const refreshAll = (options?: RefreshOptions) => {
    documents.refresh(options);
    savedViews.refetch();
    void refreshReferenceData();
  };
  // Also below an open document, whose form does not depend on the list. `AppLayout` does it for the other pages.
  // Quiet, because a phone that wakes up may not have its network yet, and the list is as good as before.
  useOnReturn(() => refreshAll({ quiet: true }));

  // ── Preview ────────────────────────────────────────────────────────────
  // The row itself stays as well: a reload may be without it for a moment.
  const [preview, setPreview] = useState<Previewed | null>(null);
  const listed = useMemo(() => rows.find((row) => row.id === preview?.row.id), [rows, preview]);
  // An edit in the panel may take the document out of the list: that is no reason to take it
  // from under the user's hands. Other filters are.
  const keepsPreview = preview?.editedIn === params;
  useEffect(() => {
    if (phase === "idle" && !stale && !listed && !keepsPreview) setPreview(null);
  }, [phase, stale, listed, keepsPreview]);
  const onPreviewSaved = (row: DocumentRow) =>
    setPreview((shown) => {
      if (!shown) return shown;
      if (shown.row.id === row.id) return { ...shown, row, editedIn: params };
      // The answer to a change of an earlier one: it has left the inbox, or Undo has put it back.
      const through = (shown.through ?? []).filter((id) => id !== row.id);
      return { ...shown, through: isInInbox(row.tags, inboxTagIds) ? through : [...through, row.id] };
    });
  // Once its row has said so, a document that is in the inbox again is one like the others. From the state as
  // it is by then: the effect above may just have closed the panel.
  useEffect(() => {
    setPreview((shown) => {
      if (!shown?.through?.length) return shown;
      const through = shown.through.filter((id) =>
        rows.some((row) => row.id === id && canLeaveInbox(row, inboxTagIds)),
      );
      return through.length < shown.through.length ? { ...shown, through } : shown;
    });
  }, [preview, rows, inboxTagIds]);
  // The rows of other filters are not shown beside an error.
  const showsRows = rows.length > 0 && !(error && stale);
  const previewed = preview && !isPhone && (showsRows || keepsPreview) ? (listed ?? preview.row) : null;
  const previewedId = previewed?.id ?? null;

  // ── Selection ──────────────────────────────────────────────────────────
  const canBulkEdit = can("change_document") || can("delete_document");
  const [store] = useState(createSelectionStore);
  const selection = canBulkEdit ? store : null;
  const selectedIds = useSelectedIds(selection);
  const [selecting, setSelecting] = useState(false);
  const selectedList = useMemo(() => [...selectedIds], [selectedIds]);
  const canChange = can("change_document");
  const selectedInInbox = useMemo(
    () => (canChange ? rows.filter(({ id, tags }) => selectedIds.has(id) && isInInbox(tags, inboxTagIds)) : []),
    [canChange, rows, selectedIds, inboxTagIds],
  );
  const endSelection = useCallback(() => {
    store.clear();
    setSelecting(false);
  }, [store]);
  /** Others may have been selected while the change was on its way. */
  const endSelectionOf = (ids: readonly number[]) => {
    store.toggle(ids, false);
    if (store.get().size === 0) setSelecting(false);
  };
  const bulk = useBulkEdit();
  // Nothing may be edited that is not in the list any more.
  useEffect(() => {
    if (phase !== "idle" || stale) return;
    const listed = new Set(rows.map((row) => row.id));
    store.set([...store.get()].filter((id) => listed.has(id)));
  }, [rows, phase, stale, store]);

  // ── Grouping ───────────────────────────────────────────────────────────
  const axes = useGroupAxes(rows, prefs);
  const axis = axes.find((a) => a.key === prefs.groupBy) ?? null;
  const collapsedKeys = axis && prefs.collapsed[axis.key];
  const collapsed = useMemo(() => new Set(collapsedKeys ?? []), [collapsedKeys]);
  const listOrder = [params, axis?.key, axis?.nested, sort?.column, sort?.direction].join("|");
  const showPreview = useCallback(
    (row: GroupedRow<DocumentRow>, through?: readonly number[]) =>
      setPreview({ row, rowId: positionOf(row).rowId, order: listOrder, through }),
    [listOrder],
  );
  const previewActions = useMemo(
    () => ({
      shownId: previewedId,
      toggle: (row: GroupedRow<DocumentRow>) =>
        row.id === previewedId ? setPreview(null) : showPreview(row),
    }),
    [previewedId, showPreview],
  );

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
    onActivate: (row, how) => {
      // Without a preview, the first of the two clicks has opened the document.
      if (how === "doubleClick" && !previewed) return;
      if (longPressed.current) longPressed.current = false;
      else if (previewed && how === "click") showPreview(row);
      else if (!isPhone || !selecting) {
        noteOpened(positionOf(row));
        openDocument(row.id);
      }
      else if (canChangeRow(row)) store.toggle([row.id], !store.get().has(row.id));
    },
    onKeyboardFocus: (row) => {
      if (previewed) showPreview(row);
    },
  });
  const { api } = grouping;
  const { noteOpened, noteLeaving, rowAfter } = useNextDocument(api, openId !== null);

  // ── Remove from inbox, in the rows ─────────────────────────────────────
  const inboxColumn = canChange && filtersOnInbox(filters, inboxTagIds);
  const { removeFromInbox, pending } = useRemoveFromInbox();
  const list = useRef<HTMLDivElement>(null);
  const hasButton = useCallback(
    (row: DocumentRow) => canLeaveInbox(row, inboxTagIds) && !pending.has(row.id),
    [inboxTagIds, pending],
  );
  const { notePress, forgetPress, onButtonGone } = useInboxColumnFocus(api, list, hasButton);
  const rowActions = useMemo<RowActions>(
    () => ({
      removeFromInbox: (row, byKeyboard) => {
        notePress(row, byKeyboard);
        void removeFromInbox(row).then((done) => {
          if (!done) forgetPress(row.id);
        });
      },
      pending,
      onButtonGone,
    }),
    [notePress, forgetPress, removeFromInbox, pending, onButtonGone],
  );

  // Grouped differently, a document has other rows. Go on from one of these, while it is where the
  // new order puts it: an edit may move it next. In a closed group it has none, until that is opened.
  const { rowData } = grouping.gridProps;
  useEffect(() => {
    if (!preview || preview.order === listOrder) return;
    const instance = instanceOf(rowData, { id: preview.row.id, rowId: preview.rowId });
    if (instance) setPreview({ ...preview, rowId: positionOf(instance).rowId, order: listOrder });
  }, [preview, listOrder, rowData]);
  const position = useMemo(
    () => preview && { id: preview.row.id, rowId: preview.rowId },
    [preview],
  );
  const { previous, next } = useRowNeighbours<DocumentRow>(
    api,
    previewed && position,
    preview?.movedIn === listOrder,
  );
  const stepTo = (row: GroupedRow<DocumentRow>, through?: readonly number[]) => {
    showPreview(row, through);
    const index = api && displayedNode(api, positionOf(row))?.rowIndex;
    if (api && index != null) bringIntoView(api, index);
  };
  // From where the panel would go on, also when an edit in it has moved the row.
  const known = { next: next && positionOf(next), changed: preview?.movedIn === listOrder };
  const openPreviewed = () => {
    if (!previewed || !position) return;
    noteOpened(position, known);
    openDocument(previewed.id);
  };
  const onLeavingInbox = () => {
    if (position) noteLeaving(position, known, preview?.through ?? []);
  };
  const onLeftInbox = (id: number) => {
    const through = [...(preview?.through ?? []), id];
    const row = rowAfter(id, through);
    if (row) stepTo(row, through);
    return row !== null;
  };
  const panel = useRef<HTMLDivElement>(null);
  const closePreview = () => {
    // The panel takes its focus with it: go on at the row it showed.
    if (api && position && panel.current?.contains(document.activeElement)) {
      const index = displayedNode(api, position)?.rowIndex;
      if (index != null) api.setFocusedCell(index, "title");
    }
    setPreview(null);
  };
  // An open document has an Escape of its own.
  useEscapeKey(previewed !== null && openId === null, closePreview);
  const wide = useMediaQuery(useTheme().breakpoints.up("lg"), { noSsr: true });
  const previewWidth = previewed ? layout.previewPanelWidth[wide ? "lg" : "sm"] : 0;
  const coveredWidth = Math.max(previewWidth - GUTTER, 0);
  const barBeside = gridWidth - coveredWidth >= barWidths(selectedInInbox.length > 0).besidePreview;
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
  const [sortDismissedFor, setSortDismissedFor] = useState<string | null>(null);
  const filterCount = countFilters(filters);

  let countText = "";
  // The rows of other filters are not what an error is about.
  if (total !== null && !(error && stale)) {
    countText =
      rows.length < total
        ? t("list.loaded", { loaded: rows.length.toLocaleString(), total: total.toLocaleString() })
        : t("list.count", { count: total });
  }
  const nestings: AxisNesting[] = [
    ...(can("view_tag") && nested
      ? [{
          axis: "tags",
          label: t("nesting.tags"),
          hint: t("nesting.tagsHint"),
          checked: prefs.nestedTags,
          onChange: (nestedTags: boolean) => setPrefs({ nestedTags }),
        }]
      : []),
    ...(can("view_storagepath")
      ? [{
          axis: "storage_path",
          label: t("nesting.storagePaths"),
          hint: t("nesting.storagePathsHint"),
          checked: prefs.storagePathFolders,
          onChange: (storagePathFolders: boolean) => setPrefs({ storagePathFolders }),
        }]
      : []),
  ];
  /** The order the list really has. */
  const shownSort = !unavailableSort ? sort : searching ? null : DEFAULT_SORT;
  const controls: ListControls = {
    search: filters.query,
    onSearchChange: (query) => setFilters({ ...filters, query }),
    axes,
    groupBy: axis?.key ?? null,
    onGroupByChange: (key) => setPrefs({ groupBy: AXIS_KEYS.find((k): k is AxisKey => k === key) ?? null }),
    nestings,
    onExpandAll: grouping.expandAll,
    onCollapseAll: grouping.collapseAll,
    sort: shownSort,
    sortIsFallback: unavailableSort !== null,
    serverSorted: long,
    relevance: !searching ? null : shownSort ? "available" : "active",
    onSortByRelevance: order.sortByRelevance,
    onRefresh: () => refreshAll(),
    countText,
  };
  const filterPanel = {
    filters,
    onChange: setFilters,
    openSections: prefs.openSections,
    onOpenSectionsChange: (openSections: typeof prefs.openSections) => setPrefs({ openSections }),
    nestings,
  };
  const tabs = {
    tab: prefs.sidebarTab,
    onTabChange: (sidebarTab: SidebarTab) => setPrefs({ sidebarTab }),
  };
  const viewsPanel = (onApplied?: () => void) =>
    can("view_savedview") ? (
      <ViewsPanel list={savedViews} actions={viewActions} onApplied={onApplied} />
    ) : null;
  // A view without its filters is none.
  const clearAll = () => viewActions.leave(clearFilters(filters));
  const activeFilters = (
    <ActiveFilters
      filters={filters}
      onChange={setFilters}
      onClearAll={clearAll}
      view={
        activeView
          ? { name: activeView.name, changed: viewActions.changed, onLeave: () => viewActions.leave() }
          : undefined
      }
      storagePathFolders={prefs.storagePathFolders}
    />
  );
  const { columnOrder, hiddenColumns, columnWidths } = DEFAULT_PREFS;

  // ── Content ────────────────────────────────────────────────────────────
  const bulkBar = (isPhone && selecting) || selectedList.length > 0;
  const bulkProps = {
    ids: selectedList,
    inInbox: selectedInInbox,
    bulk,
    onClear: endSelection,
    onFinished: endSelectionOf,
    covered: openId !== null,
  };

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
            sort={unavailableSort ? null : sort}
            onSortChange={setSort}
            serverSorted={long}
            inboxColumn={inboxColumn}
            onNearEnd={long ? documents.loadMore : undefined}
            prefs={prefs}
            onPrefsChange={setPrefs}
            scrollKey={`${documents.resultKey}|${axis?.key}${axis?.nested ? " nested" : ""}|${sort?.column} ${sort?.direction}`}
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
    if (phase !== "idle" && !documents.quiet) return <GridSkeleton phone={isPhone} />;
    if (filterCount > 0 || searching) {
      return (
        <EmptyState
          icon="search_off"
          title={t("empty.noMatchTitle")}
          hint={t("empty.noMatchHint")}
          action={
            <Button variant="outlined" onClick={() => viewActions.leave(NO_FILTERS)}>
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

  const sortNoticeKey = `${params}|${unavailableSort?.column}`;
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
      {documents.capped && axis && dismissedFor !== params && (
        <Alert severity="info" onClose={() => setDismissedFor(params)} closeText={t("common:actions.close")}>
          {t("list.capped", { max: rows.length.toLocaleString() })}
        </Alert>
      )}
      {unavailableSort && sortDismissedFor !== sortNoticeKey && (
        <Alert
          severity="info"
          onClose={() => setSortDismissedFor(sortNoticeKey)}
          closeText={t("common:actions.close")}
        >
          {searching
            ? t("list.sortUnavailableSearch", { column: columnLabels[unavailableSort.column] })
            : t("list.sortUnavailable", { column: columnLabels[unavailableSort.column] })}
        </Alert>
      )}
    </>
  );

  const surface = (
    <Box
      ref={list}
      // For the focus when the last document has left an inbox list.
      tabIndex={-1}
      sx={{
        "&:focus-visible": { outline: "none" },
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
      {/* The columns have a button for it, and headers that are dragged. */}
      {isPhone && <PullToRefresh onRefresh={controls.onRefresh} refreshing={phase !== "idle"} />}
      {phase !== "idle" && rows.length > 0 && (
        <LinearProgress
          aria-label={t("common:states.loading")}
          // One page of a long list is no measurable part of it.
          variant={phase === "appending" && total && !long ? "determinate" : "indeterminate"}
          value={total ? (100 * rows.length) / Math.min(total, limits.max_documents) : 0}
          sx={{ position: "absolute", top: 0, left: 0, right: 0, height: 2, zIndex: 5 }}
        />
      )}
      <PreviewContext.Provider value={previewActions}>
        <RowActionsContext.Provider value={rowActions}>{content()}</RowActionsContext.Provider>
      </PreviewContext.Provider>
      {!isPhone && bulkBar && (
        <BulkBar
          {...bulkProps}
          insetEnd={barBeside ? coveredWidth : 0}
        />
      )}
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
            {activeFilters}
            {notices}
          </Box>
          {surface}
          {bulkBar && <BulkBar {...bulkProps} />}
          <FilterSheet
            {...filterPanel}
            open={filtersOpen}
            onClose={() => setFiltersOpen(false)}
            {...tabs}
            onClearAll={clearAll}
            views={viewsPanel(() => setFiltersOpen(false))}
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
        {...filterPanel}
        open={sidebarOpen}
        onOpenChange={(open) => setPrefs({ sidebarOpen: open })}
        {...tabs}
        onClearAll={clearAll}
        columns={{
          order: prefs.columnOrder,
          hidden: prefs.hiddenColumns,
          onHiddenChange: (hidden) => setPrefs({ hiddenColumns: hidden }),
          onReset: columnsChanged(prefs)
            ? () => setPrefs({ columnOrder, hiddenColumns, columnWidths })
            : null,
        }}
        views={viewsPanel()}
      />
      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          gap: 1.25,
          px: `${GUTTER}px`,
          pt: 1.375,
          pb: `${GUTTER}px`,
        }}
      >
        <Toolbar {...controls} compact={narrow} />
        {activeFilters}
        {notices}
        {surface}
      </Box>
      <PreviewPanel
        ref={panel}
        row={previewed}
        covered={openId !== null}
        onPrevious={previous ? () => stepTo(previous) : undefined}
        onNext={next ? () => stepTo(next) : undefined}
        onOpen={openPreviewed}
        onClose={closePreview}
        detailsOpen={prefs.previewDetails ?? !isCompact}
        onDetailsOpenChange={(previewDetails) => setPrefs({ previewDetails })}
        onSaved={onPreviewSaved}
        onLeavingInbox={onLeavingInbox}
        onLeftInbox={onLeftInbox}
        paddingBottom={bulkBar && !barBeside ? ROOM_FOR_BULK_BAR + GUTTER : 0}
      />
    </Box>
  );
}
