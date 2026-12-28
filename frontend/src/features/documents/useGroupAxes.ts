import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { GroupAxis } from "@/components/grid/rowGrouping";
import { useAuth } from "@/hooks/useAuth";
import { useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import { isHexColor } from "@/lib/color";
import { parseDate } from "@/lib/dates";
import { buildStoragePathTree, type StoragePathNode } from "@/lib/storagePathTree";
import { inboxFirst, tagTree } from "@/lib/tagTree";
import { flattenTree } from "@/lib/tree";
import { brand } from "@/theme";
import type { DocumentRow, Permission, StoragePath, Tag } from "@/types";
import { folderKey, HIDDEN_PATHS_KEY } from "./groupKeys";
import type { AxisKey } from "./prefs";

export type DocumentAxis = GroupAxis<DocumentRow> & { key: AxisKey };

/** The periods that occur, newest first. All in one colour: time has an order of its own. */
function periods(rows: readonly DocumentRow[], length: number, label: (key: string) => string) {
  const keys = new Set(rows.map((row) => row.created.slice(0, length)));
  return [...keys]
    .sort()
    .reverse()
    .map((key) => ({ key, label: label(key), color: brand.primary }));
}

function monthLabel(key: string, language: string | undefined): string {
  const date = parseDate(`${key}-01`);
  return date
    ? new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(date)
    : key;
}

interface FolderGroup {
  key: string;
  label: string;
  parent?: string;
  own: StoragePathNode["own"];
}

/** Every folder, each before what is inside it. Not by the keys of the tree, which are names. */
const folderGroups = (
  nodes: readonly StoragePathNode[],
  depth = 1,
  parent?: string,
): FolderGroup[] =>
  nodes.flatMap(({ label, ids, own, children }) => {
    const key = folderKey(depth, ids);
    return [{ key, label, parent, own }, ...folderGroups(children, depth + 1, key)];
  });

/** Storage paths by their full names, or as the folders these names stand for. */
function storagePathGroups(paths: readonly StoragePath[], nested: boolean, language?: string) {
  if (!nested) {
    return {
      vocab: paths.map(({ id, name }) => ({ key: String(id), label: name })),
      keyOf: new Map(paths.map(({ id }) => [id, String(id)])),
    };
  }
  const folders = folderGroups(buildStoragePathTree(paths, language));
  return {
    nested,
    // Like loose files below the folders of a file manager. On top they would hide the folders.
    notSetLast: true,
    vocab: folders.map(({ key, label, parent }) => ({ key, label, parent })),
    keyOf: new Map(folders.flatMap(({ key, own }) => own.map(({ id }) => [id, key] as const))),
  };
}

/**
 * Tags side by side, a document under each it has; or inside their parents, a document only under
 * the deepest it has. Paperless-ngx gives it the parents as well, where it would be a second time.
 */
function tagGroups(tags: readonly Tag[], nested: boolean) {
  const colorOf = ({ color }: Tag) => (isHexColor(color) ? color : undefined);
  const tree = tagTree(tags);
  if (!nested || !tree.nested) {
    return {
      groupKeysOf: (row: DocumentRow) => row.tags.map(String),
      vocab: inboxFirst(tags).map((tag) => ({
        key: String(tag.id),
        label: tag.name,
        color: colorOf(tag),
      })),
    };
  }
  return {
    nested: true,
    pills: true,
    notSetLast: true,
    // Not the id: the rows of a flat list have that, and the grid would take them for the same.
    groupKeysOf: (row: DocumentRow) =>
      tree.deepest(row.tags).map((id) => tree.node(id)?.key ?? String(id)),
    vocab: flattenTree(tree.roots).map(({ key, label, tag, parent }) => ({
      key,
      label,
      parent,
      color: colorOf(tag),
    })),
  };
}

export interface Nesting {
  storagePathFolders: boolean;
  nestedTags: boolean;
}

const NEEDS: Partial<Record<AxisKey, Permission>> = {
  tags: "view_tag",
  correspondent: "view_correspondent",
  document_type: "view_documenttype",
  storage_path: "view_storagepath",
};

/** Whether `useGroupAxes` offers this axis. Loading depends on it, before there are rows. */
export function canGroupBy(axis: AxisKey, can: (permission: Permission) => boolean): boolean {
  const permission = NEEDS[axis];
  return !permission || can(permission);
}

/** The ways to group documents, without those about data the user may not see. */
export function useGroupAxes(
  rows: readonly DocumentRow[],
  { storagePathFolders, nestedTags }: Nesting,
): DocumentAxis[] {
  const { t, i18n } = useTranslation("documents");
  const language = i18n.resolvedLanguage;
  const { can } = useAuth();
  const { tags, correspondents, documentTypes, storagePaths, statusOf } = useReferenceData();
  const nameOf = useReferenceName();

  return useMemo(() => {
    const entity = (id: number | null) => (id === null ? [] : [String(id)]);
    const vocabOf = (items: readonly { id: number; name: string }[]) =>
      items.map(({ id, name }) => ({ key: String(id), label: name }));
    const { keyOf, ...pathGroups } = storagePathGroups(storagePaths, storagePathFolders, language);
    /** They share one group, which has a name when all of them have been looked for. */
    const hiddenPathsLabel = () => {
      const ids = rows.flatMap(({ storage_path: id }) => (id === null || keyOf.has(id) ? [] : [id]));
      const id = ids.find((x) => statusOf("storagePaths", x) === "pending") ?? ids[0] ?? null;
      return nameOf("storagePaths", id) ?? "";
    };
    const axes: DocumentAxis[] = [
      {
        key: "tags",
        label: t("axes.tags"),
        notSetLabel: t("axes.noTags"),
        strayLabel: (key) => nameOf("tags", Number(key)) ?? key,
        ...tagGroups(tags, nestedTags),
      },
      {
        key: "correspondent",
        label: t("axes.correspondent"),
        notSetLabel: t("axes.noCorrespondent"),
        groupKeysOf: (row) => entity(row.correspondent),
        vocab: vocabOf(correspondents),
        strayLabel: (key) => nameOf("correspondents", Number(key)) ?? key,
      },
      {
        key: "document_type",
        label: t("axes.documentType"),
        notSetLabel: t("axes.noDocumentType"),
        groupKeysOf: (row) => entity(row.document_type),
        vocab: vocabOf(documentTypes),
        strayLabel: (key) => nameOf("documentTypes", Number(key)) ?? key,
      },
      {
        key: "storage_path",
        label: t("axes.storagePath"),
        notSetLabel: t("axes.noStoragePath"),
        groupKeysOf: ({ storage_path: id }) =>
          id === null ? [] : [keyOf.get(id) ?? HIDDEN_PATHS_KEY],
        strayLabel: hiddenPathsLabel,
        ...pathGroups,
      },
      {
        key: "year",
        label: t("axes.year"),
        notSetLabel: t("axes.noDate"),
        groupKeysOf: (row) => [row.created.slice(0, 4)],
        vocab: periods(rows, 4, (key) => key),
      },
      {
        key: "month",
        label: t("axes.month"),
        notSetLabel: t("axes.noDate"),
        groupKeysOf: (row) => [row.created.slice(0, 7)],
        vocab: periods(rows, 7, (key) => monthLabel(key, language)),
      },
    ];
    return axes.filter(({ key }) => canGroupBy(key, can));
  }, [
    rows,
    tags,
    correspondents,
    documentTypes,
    storagePaths,
    storagePathFolders,
    nestedTags,
    statusOf,
    nameOf,
    can,
    t,
    language,
  ]);
}
