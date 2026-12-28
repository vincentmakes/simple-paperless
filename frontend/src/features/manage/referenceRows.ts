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

/** One line of the list. */
export interface ReferenceRow {
  item: ReferenceItem;
  /** How deep it is among nested tags; 0 for everything else. */
  level: number;
  /** The name of the tag right above it. */
  parent?: string;
}

/** The entries whose name contains the search, sorted. Equal ones stay in name order. */
export function visibleRows(items: readonly ReferenceItem[], search: string, sort: Sort): ReferenceRow[] {
  const wanted = fold(search.trim());
  return items
    .filter((item) => fold(item.name).includes(wanted))
    .sort(comparator(sort))
    .map((item) => ({ item, level: 0 }));
}

/**
 * The same for tags, each below its parent: only siblings are sorted. The tags above a match are
 * there too, since the place of a tag says little without them.
 */
export function visibleTagRows(roots: readonly TagNode[], search: string, sort: Sort): ReferenceRow[] {
  const wanted = fold(search.trim());
  const compare = comparator(sort);
  const rowsIn = (nodes: readonly TagNode[], level: number, parent?: string): ReferenceRow[] =>
    [...nodes]
      .sort((a, b) => compare(a.tag, b.tag))
      .flatMap(({ tag, children }) => {
        const inside = rowsIn(children, level + 1, tag.name);
        return inside.length > 0 || fold(tag.name).includes(wanted)
          ? [{ item: tag, level, parent }, ...inside]
          : [];
      });
  return rowsIn(roots, 0);
}

function comparator({ key, direction }: Sort) {
  const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const byName = (a: ReferenceItem, b: ReferenceItem) => names.compare(a.name, b.name);
  const sign = direction === "asc" ? 1 : -1;

  return (a: ReferenceItem, b: ReferenceItem) => {
    if (key === "name") return sign * byName(a, b);
    if (key === "documents") {
      return sign * (a.document_count - b.document_count) || byName(a, b);
    }
    const [dateA, dateB] = [lastCorrespondence(a), lastCorrespondence(b)];
    // Without a date an entry is last, whichever way round.
    if (!dateA || !dateB) return Number(!dateA) - Number(!dateB) || byName(a, b);
    return sign * dateA.localeCompare(dateB) || byName(a, b);
  };
}
