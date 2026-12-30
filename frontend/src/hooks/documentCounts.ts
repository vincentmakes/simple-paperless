import type { DocumentCounts, ReferenceItems, ReferenceKind } from "@/types";

/** How many documents the items of each kind have, by id. An item may be missing. */
export type Counts = Readonly<Record<ReferenceKind, ReadonlyMap<number, number>>>;

const KEYS = {
  tags: "tags",
  correspondents: "correspondents",
  documentTypes: "document_types",
  storagePaths: "storage_paths",
} as const satisfies Record<ReferenceKind, keyof DocumentCounts>;

function readKind(raw: unknown): ReadonlyMap<number, number> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new TypeError("The counts have an unknown shape");
  }
  // A single number that cannot be read is as good as none.
  return new Map(
    Object.entries(raw)
      .filter(([, count]) => Number.isInteger(count) && count >= 0)
      .map(([id, count]) => [Number(id), count]),
  );
}

/** The counts in an answer. Throws when it has another shape, which would otherwise break every page. */
export function readCounts(answer: unknown): Counts {
  const raw = (answer ?? {}) as Partial<Record<string, unknown>>;
  return {
    tags: readKind(raw[KEYS.tags]),
    correspondents: readKind(raw[KEYS.correspondents]),
    documentTypes: readKind(raw[KEYS.documentTypes]),
    storagePaths: readKind(raw[KEYS.storagePaths]),
  };
}

const same = (a: ReadonlyMap<number, number>, b: ReadonlyMap<number, number>) =>
  a.size === b.size && [...a].every(([id, count]) => b.get(id) === count);

/** `next`, with the objects of `before` for whatever has not changed. */
export function keepUnchanged(before: Counts | null, next: Counts): Counts {
  if (!before) return next;
  const kept = <K extends ReferenceKind>(kind: K) => (same(before[kind], next[kind]) ? before[kind] : next[kind]);
  const counts: Counts = {
    tags: kept("tags"),
    correspondents: kept("correspondents"),
    documentTypes: kept("documentTypes"),
    storagePaths: kept("storagePaths"),
  };
  return (Object.keys(counts) as ReferenceKind[]).every((kind) => counts[kind] === before[kind]) ? before : counts;
}

type Item = ReferenceItems[ReferenceKind];
/** What was last made of a list, and of an item in it. The key is what the server sent. */
const lists = new WeakMap<readonly Item[], readonly Item[]>();
const items = new WeakMap<Item, Item>();

function withCount<T extends Item>(item: T, count: number): T {
  if (item.document_count === count) return item;
  const last = items.get(item) as T | undefined;
  if (last?.document_count === count) return last;
  const counted = { ...item, document_count: count };
  items.set(item, counted);
  return counted;
}

/**
 * A list with these counts in place of the server's own. An item they do not name is newer than they
 * are, and keeps its own. The same numbers give the same objects: the tree of the tags and whatever
 * else is made from a list would be made again otherwise, after every change to a document.
 */
export function withCounts<T extends Item>(list: T[], counts: ReadonlyMap<number, number> | undefined): T[] {
  if (!counts) return list;
  const last = (lists.get(list) ?? list) as T[];
  const counted = list.map((item) => withCount(item, counts.get(item.id) ?? item.document_count));
  if (counted.every((item, index) => item === last[index])) return last;
  lists.set(list, counted);
  return counted;
}
