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

/** The entries whose name contains the search, sorted. Equal ones stay in name order. */
export function visibleRows<T extends ReferenceItem>(
  items: readonly T[],
  search: string,
  { key, direction }: Sort,
): T[] {
  const wanted = fold(search.trim());
  const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const byName = (a: T, b: T) => names.compare(a.name, b.name);
  const sign = direction === "asc" ? 1 : -1;

  return items
    .filter((item) => fold(item.name).includes(wanted))
    .sort((a, b) => {
      if (key === "name") return sign * byName(a, b);
      if (key === "documents") {
        return sign * (a.document_count - b.document_count) || byName(a, b);
      }
      const [dateA, dateB] = [lastCorrespondence(a), lastCorrespondence(b)];
      // Without a date an entry is last, whichever way round.
      if (!dateA || !dateB) return Number(!dateA) - Number(!dateB) || byName(a, b);
      return sign * dateA.localeCompare(dateB) || byName(a, b);
    });
}
