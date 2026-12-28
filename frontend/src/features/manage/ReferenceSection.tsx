import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import ConfirmDialog from "@/components/ConfirmDialog";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import LoadingState from "@/components/LoadingState";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import {
  REFERENCE_PATHS,
  REFERENCE_PERMISSION_OBJECT,
  useReferenceData,
} from "@/hooks/useReferenceData";
import { useTagTree } from "@/hooks/useTagTree";
import { useIsPhone } from "@/hooks/useViewport";
import { appEvents } from "@/lib/appEvents";
import { buildStoragePathTree, storagePathsInside, type StoragePathNode } from "@/lib/storagePathTree";
import { iconSize } from "@/theme";
import type { ReferenceKind } from "@/types";
import FolderDialog from "./FolderDialog";
import ReferenceDialog from "./ReferenceDialog";
import ReferenceRows from "./ReferenceRows";
import {
  canRenameInside,
  DEFAULT_SORT,
  nextSort,
  visibleRows,
  visibleStoragePathRows,
  visibleTagRows,
  type ReferenceItem,
  type ReferenceRow,
  type SortKey,
} from "./referenceRows";
import ReferenceTable from "./ReferenceTable";
import { someNames } from "./someNames";
import { useSortColumns } from "./useSortColumns";

const ICONS: Record<ReferenceKind, IconName> = {
  tags: "sell",
  correspondents: "person",
  documentTypes: "description",
  storagePaths: "folder",
};

/** More entries than this are drawn on request: a list is read, not scrolled for ever. */
const STEP = 200;

/** What a dialog is about. A storage path or folder comes with its place in the tree. */
interface Subject {
  item: ReferenceItem | null;
  node?: StoragePathNode;
  /** Where a new storage path begins. */
  folder?: string;
}

/** One tab: the list of a kind with everything that can be done to it. */
export default function ReferenceSection({ kind }: { kind: ReferenceKind }) {
  const { t, i18n } = useTranslation("manage");
  const isPhone = useIsPhone();
  const { can } = useAuth();
  const notify = useNotify();
  const reference = useReferenceData();
  const { refresh, loading, error } = reference;
  const items: ReferenceItem[] = reference[kind];

  const [search, setSearch] = useState("");
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [shown, setShown] = useState(STEP);
  // What a dialog is about stays while the dialog fades out.
  const [editing, setEditing] = useState({ open: false, about: { item: null } as Subject, use: 0 });
  const [renaming, setRenaming] = useState({ open: false, node: null as StoragePathNode | null, use: 0 });
  const [deleting, setDeleting] = useState({ open: false, item: null, node: undefined } as Subject & { open: boolean });
  const [busy, setBusy] = useState(false);

  // Counts change with every upload and edit.
  useEffect(() => void refresh(kind), [refresh, kind]);

  const tree = useTagTree();
  const folders = useMemo(
    () => (kind === "storagePaths" ? buildStoragePathTree(reference.storagePaths, i18n.resolvedLanguage) : []),
    [kind, reference.storagePaths, i18n.resolvedLanguage],
  );
  const rows = useMemo(
    () =>
      kind === "tags"
        ? visibleTagRows(tree.roots, search, sort)
        : kind === "storagePaths"
          ? visibleStoragePathRows(folders, search, sort)
          : visibleRows(items, search, sort),
    [kind, tree, folders, items, search, sort],
  );
  const below = kind === "tags" && deleting.item ? tree.sort(tree.below(deleting.item.id)) : [];
  const object = REFERENCE_PERMISSION_OBJECT[kind];
  const canAdd = can(`add_${object}`);
  const canChange = can(`change_${object}`);
  const openEditor = (about: Subject) =>
    setEditing(({ use }) => ({ open: true, about, use: use + 1 }));

  const remove = async () => {
    const { item } = deleting;
    if (!item) return;
    setBusy(true);
    try {
      await api.delete(`${REFERENCE_PATHS[kind]}/${item.id}`);
      appEvents.emit("referenceDataChanged", { kind });
      // The documents that had it changed too.
      if (item.document_count > 0 || below.some((id) => tree.node(id)!.tag.document_count > 0))
        appEvents.emit("documentsChanged");
      notify.success(t("deleted", { name: item.name }));
      setDeleting((current) => ({ ...current, open: false }));
    } catch (err) {
      notify.apiError(err);
    } finally {
      setBusy(false);
    }
  };

  const text = {
    tags: {
      add: t("tags.new"),
      search: t("search.tags"),
      emptyTitle: t("tags.emptyTitle"),
      emptyHint: t("tags.emptyHint"),
      affected: (count: number) => t("delete.tags", { count }),
    },
    correspondents: {
      add: t("correspondents.new"),
      search: t("search.correspondents"),
      emptyTitle: t("correspondents.emptyTitle"),
      emptyHint: t("correspondents.emptyHint"),
      affected: (count: number) => t("delete.correspondents", { count }),
    },
    documentTypes: {
      add: t("documentTypes.new"),
      search: t("search.documentTypes"),
      emptyTitle: t("documentTypes.emptyTitle"),
      emptyHint: t("documentTypes.emptyHint"),
      affected: (count: number) => t("delete.documentTypes", { count }),
    },
    storagePaths: {
      add: t("storagePaths.new"),
      search: t("search.storagePaths"),
      emptyTitle: t("storagePaths.emptyTitle"),
      emptyHint: t("storagePaths.emptyHint"),
      affected: (count: number) => t("delete.storagePaths", { count }),
    },
  }[kind];

  const { names, more } = someNames(
    below.map((id) => tree.node(id)!.label),
    i18n.resolvedLanguage,
  );
  const belowText =
    more > 0
      ? t("delete.belowAndMore", { total: below.length, names, count: more })
      : t("delete.below", { names, count: below.length });

  // Unlike tags: a storage path has no parent in Paperless-ngx that could take them along.
  const inside = deleting.node ? storagePathsInside(deleting.node).map((item) => item.name) : [];
  const kept = someNames(inside, i18n.resolvedLanguage);
  const insideText =
    kept.more > 0
      ? t("delete.insideAndMore", { total: inside.length, names: kept.names, count: kept.more })
      : t("delete.inside", { names: kept.names, count: inside.length });

  const addButton = canAdd && (
    <Button
      variant="contained"
      onClick={() => openEditor({ item: null })}
      startIcon={<MaterialSymbol icon="add" size={iconSize.sm} />}
      sx={{ flexShrink: 0, whiteSpace: "nowrap" }}
    >
      {text.add}
    </Button>
  );
  const list = {
    kind,
    rows: rows.slice(0, shown),
    linkDocuments: can("view_document"),
    onAddInside: ({ node }: ReferenceRow) =>
      canAdd && node ? () => openEditor({ item: null, folder: node.fullName }) : undefined,
    onEdit: (row: ReferenceRow) => {
      if (!canChange) return undefined;
      if (row.kind === "item") return row.item.user_can_change ? () => openEditor({ item: row.item, node: row.node }) : undefined;
      const { node } = row;
      return canRenameInside(node)
        ? () => setRenaming(({ use }) => ({ open: true, node, use: use + 1 }))
        : undefined;
    },
    onDelete: (row: ReferenceRow) =>
      row.kind === "item" && can(`delete_${object}`) && row.item.user_can_change
        ? () => setDeleting({ open: true, item: row.item, node: row.node })
        : undefined,
  };

  const content = () => {
    if (items.length === 0) {
      if (loading) return <LoadingState />;
      if (error) return <ErrorState error={error} onRetry={() => void refresh(kind)} />;
      return (
        <EmptyState
          icon={ICONS[kind]}
          title={text.emptyTitle}
          hint={text.emptyHint}
          action={addButton || undefined}
        />
      );
    }
    return (
      <>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5, mb: 2 }}>
          <TextField
            size="small"
            type="text"
            role="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setShown(STEP);
            }}
            placeholder={text.search}
            sx={{ flex: { xs: "1 1 100%", sm: "0 1 320px" } }}
            slotProps={{
              htmlInput: { "aria-label": text.search, enterKeyHint: "search" },
              input: {
                sx: { minHeight: { xs: 44, sm: 0 }, bgcolor: "background.paper" },
                startAdornment: (
                  <InputAdornment position="start">
                    <MaterialSymbol icon="search" size={iconSize.md} />
                  </InputAdornment>
                ),
                endAdornment: search && (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      edge="end"
                      aria-label={t("search.clear")}
                      onClick={() => setSearch("")}
                    >
                      <MaterialSymbol icon="close" size={iconSize.sm} />
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            {isPhone && <SortControl kind={kind} sort={sort} onSort={(key) => setSort(nextSort(sort, key))} />}
          </Box>
          {addButton}
        </Box>
        {rows.length === 0 ? (
          <EmptyState icon="search_off" title={t("search.empty", { query: search.trim() })} />
        ) : isPhone ? (
          <ReferenceRows {...list} />
        ) : (
          <ReferenceTable
            {...list}
            sort={sort}
            onSort={(key) => setSort((current) => nextSort(current, key))}
          />
        )}
        {rows.length > shown && (
          <Button onClick={() => setShown((n) => n + STEP)} sx={{ alignSelf: "center", mt: 2 }}>
            {t("showMore")}
          </Button>
        )}
      </>
    );
  };

  return (
    <>
      {content()}
      <ReferenceDialog
        key={editing.use}
        open={editing.open}
        kind={kind}
        item={editing.about.item}
        node={editing.about.node}
        folder={editing.about.folder}
        count={items.length}
        onClose={() => setEditing((current) => ({ ...current, open: false }))}
      />
      {renaming.node && (
        <FolderDialog
          key={`folder-${renaming.use}`}
          open={renaming.open}
          node={renaming.node}
          onClose={() => setRenaming((current) => ({ ...current, open: false }))}
        />
      )}
      <ConfirmDialog
        open={deleting.open}
        destructive
        busy={busy}
        title={t("delete.title", { name: deleting.item?.name })}
        body={
          <>
            {deleting.item?.document_count
              ? text.affected(deleting.item.document_count)
              : t("delete.unused")}
            {below.length > 0 && <Box sx={{ mt: 1.5, color: "text.primary" }}>{belowText}</Box>}
            {inside.length > 0 && <Box sx={{ mt: 1.5, color: "text.primary" }}>{insideText}</Box>}
          </>
        }
        onConfirm={() => void remove()}
        onClose={() => setDeleting((current) => ({ ...current, open: false }))}
      />
    </>
  );
}

/** Table headers do the sorting where there is a table; phones get this instead. */
function SortControl({
  kind,
  sort,
  onSort,
}: {
  kind: ReferenceKind;
  sort: typeof DEFAULT_SORT;
  onSort: (key: SortKey) => void;
}) {
  const { t } = useTranslation("manage");
  const direction = sort.direction === "asc" ? t("sort.ascending") : t("sort.descending");
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
      <TextField
        select
        size="small"
        variant="outlined"
        value={sort.key}
        onChange={(event) => onSort(event.target.value as SortKey)}
        slotProps={{
          htmlInput: { "aria-label": t("sort.label") },
          input: { sx: { height: 44, bgcolor: "background.paper" } },
        }}
        sx={{ minWidth: 0, flex: "0 1 auto" }}
      >
        {useSortColumns(kind).map(({ key, label }) => (
          <MenuItem key={key} value={key}>
            {label}
          </MenuItem>
        ))}
      </TextField>
      <IconButton
        aria-label={`${t("sort.reverse")} (${direction})`}
        onClick={() => onSort(sort.key)}
        sx={{ color: "text.secondary" }}
      >
        <MaterialSymbol
          icon={sort.direction === "asc" ? "arrow_upward" : "arrow_downward"}
          size={iconSize.md}
        />
      </IconButton>
    </Box>
  );
}
