import { storagePathsInside, type StoragePathNode } from "@/lib/storagePathTree";
import type { TagNode } from "@/lib/tagTree";
import type { ReferenceItems, ReferenceKind } from "@/types";

export type ReferenceItem = ReferenceItems[ReferenceKind];
export type SortKey = "name" | "documents" | "lastCorrespondence";
export interface Sort {
  key: SortKey;
  direction: "asc" | "desc";
}

export const DEFAULT_SORT: Sort = { key: "name", direction: "asc" };

/** Clicking the sorted column turns it round; numbers and dates start with the largest. */
export function nextSort(current: Sort, key: SortKey): Sort {
  if (current.key === key) {
    return { key, direction: current.direction === "asc" ? "desc" : "asc" };
  }
  return { key, direction: key === "name" ? "asc" : "desc" };
}

export const lastCorrespondence = (item: ReferenceItem): string | null =>
  "last_correspondence" in item ? item.last_correspondence : null;

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase();

/** An entry of Paperless-ngx. */
interface ItemContent {
  kind: "item";
  item: ReferenceItem;
  /** What the row shows: the name, for a storage path the last part of it. */
  label: string;
  /** Only for a storage path: its place among the folders. */
  node?: StoragePathNode;
}

/** A folder that is in the names of storage paths only, and no storage path itself. */
interface FolderContent {
  kind: "folder";
  label: string;
  node: StoragePathNode;
}

interface Place {
  /** How deep it is in a tree; 0 for everything else. */
  level: number;
  /** What the row right above it in the tree shows. */
  parent?: string;
  /** One entry per level: whether the line of that level goes on below this row. See `TreeLines`. */
  lines: readonly boolean[];
}

export type ItemRow = ItemContent & Place;
export type FolderRow = FolderContent & Place;
/** One line of the list. */
export type ReferenceRow = ItemRow | FolderRow;

/** Unique in the list: the key of a folder is never mistaken for an id. */
export const rowKey = (row: ReferenceRow) => (row.kind === "item" ? row.item.id : row.node.key);

/** The name in full, as Paperless-ngx has it. */
export const rowName = (row: ReferenceRow) => (row.kind === "item" ? row.item.name : row.node.fullName);

/** The documents a row counts, and the ids that lead to them. A folder stands for all it holds. */
export const rowDocuments = (row: ReferenceRow): { count: number; ids: readonly number[] } =>
  row.kind === "item"
    ? { count: row.item.document_count, ids: [row.item.id] }
    : { count: row.node.documentCount, ids: row.node.ids };

/** Whether there is anything in the folder that this user may rename. */
export const canRenameInside = (node: StoragePathNode) =>
  storagePathsInside(node).some((item) => item.user_can_change);

/** The entries whose name contains the search, sorted. Equal ones stay in name order. */
export function visibleRows(items: readonly ReferenceItem[], search: string, sort: Sort): ItemRow[] {
  const wanted = fold(search.trim());
  const compare = comparator(sort);
  return items
    .filter((item) => fold(item.name).includes(wanted))
    .map((item): ItemRow => ({ kind: "item", item, label: item.name, level: 0, lines: [] }))
    .sort((a, b) => compare(sortable(a), sortable(b)));
}

/** An entry of a tree that the search has left, with what is left inside it. */
interface Branch {
  content: ItemContent | FolderContent;
  inside: Branch[];
}

/** The rows of a tree, each before what is inside it: only siblings are sorted. */
function treeRows(
  branches: readonly Branch[],
  compare: (a: Sortable, b: Sortable) => number,
  above?: Pick<ReferenceRow, "label" | "lines">,
): ReferenceRow[] {
  return [...branches]
    .sort((a, b) => compare(sortable(a.content), sortable(b.content)))
    .flatMap(({ content, inside }, i) => {
      const lines = above ? [...above.lines, i < branches.length - 1] : [];
      const row: ReferenceRow = { ...content, level: lines.length, parent: above?.label, lines };
      return [row, ...treeRows(inside, compare, row)];
    });
}

/**
 * The same for tags, each below its parent. The tags above a match are there too, since the place
 * of a tag says little without them.
 */
export function visibleTagRows(roots: readonly TagNode[], search: string, sort: Sort): ReferenceRow[] {
  const wanted = fold(search.trim());
  const left = (nodes: readonly TagNode[]): Branch[] =>
    nodes.flatMap(({ tag, children }) => {
      const inside = left(children);
      return inside.length > 0 || fold(tag.name).includes(wanted)
        ? [{ content: { kind: "item", item: tag, label: tag.name }, inside }]
        : [];
    });
  return treeRows(left(roots), comparator(sort));
}

/** The same for storage paths, as folders. With a "/", the search is for a piece of the full name. */
export function visibleStoragePathRows(
  roots: readonly StoragePathNode[],
  search: string,
  sort: Sort,
): ReferenceRow[] {
  const wanted = fold(search.trim());
  const left = (nodes: readonly StoragePathNode[]): Branch[] =>
    nodes.flatMap((node): Branch[] => {
      const { label, own, children } = node;
      const inside = left(children);
      const text = wanted.includes("/") ? node.fullName : label;
      if (inside.length === 0 && !fold(text).includes(wanted)) return [];
      if (own.length === 0) return [{ content: { kind: "folder", label, node }, inside }];
      // Names that differ in case only are one folder. What is in it stands below the first of them.
      return own.map((item, i) => ({
        content: { kind: "item", item, label, node },
        inside: i === 0 ? inside : [],
      }));
    });
  return treeRows(left(roots), comparator(sort));
}

interface Sortable {
  name: string;
  documents: number;
  date: string | null;
}

/** What a row is sorted by is what it shows. */
const sortable = (content: ItemContent | FolderContent): Sortable =>
  content.kind === "item"
    ? {
        name: content.label,
        documents: content.item.document_count,
        date: lastCorrespondence(content.item),
      }
    : { name: content.label, documents: content.node.documentCount, date: null };

function comparator({ key, direction }: Sort) {
  const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const byName = (a: Sortable, b: Sortable) => names.compare(a.name, b.name);
  const sign = direction === "asc" ? 1 : -1;

  return (a: Sortable, b: Sortable) => {
    if (key === "name") return sign * byName(a, b);
    if (key === "documents") return sign * (a.documents - b.documents) || byName(a, b);
    // Without a date an entry is last, whichever way round.
    if (!a.date || !b.date) return Number(!a.date) - Number(!b.date) || byName(a, b);
    return sign * a.date.localeCompare(b.date) || byName(a, b);
  };
}
