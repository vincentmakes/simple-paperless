/**
 * Storage paths as folders. Paperless-ngx keeps them in a flat list; the tree
 * is read from their names, which are split at "/": "Finance/Taxes" is Taxes
 * inside Finance. It is a view of this app and says nothing about the disk.
 */
import type { StoragePath } from "@/types";

type Item = Pick<StoragePath, "id" | "name" | "document_count">;

export interface StoragePathNode {
  /** The folded name with a leading "/", so that it is never mistaken for an id. */
  key: string;
  label: string;
  /** The labels from the top down to this one: "Finance/Taxes". */
  fullName: string;
  /** The storage paths with exactly this name. Usually one; none for a mere folder. */
  own: Item[];
  children: StoragePathNode[];
  /** Every storage path in here, its own first. */
  ids: number[];
  /** Documents in here. A document has one storage path, so nothing counts twice. */
  documentCount: number;
}

/** Text as it is compared: case, and how an accent is stored, make no difference. */
export const fold = (text: string) => text.normalize("NFC").toLowerCase();

/** The folders a name stands for. One made of slashes alone is taken as it is. */
export function splitName(name: string): string[] {
  const parts = name.split("/").map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 ? parts : [name.trim()];
}

/** What a folder stands for: its own storage paths and those of its children. */
const contentsOf = ({ own, children }: Pick<StoragePathNode, "own" | "children">) => ({
  ids: [...own.map(({ id }) => id), ...children.flatMap((child) => child.ids)],
  documentCount:
    own.reduce((sum, item) => sum + item.document_count, 0) +
    children.reduce((sum, child) => sum + child.documentCount, 0),
});

/** The tree of these storage paths, every level sorted by name. */
export function buildStoragePathTree(items: readonly Item[], language?: string): StoragePathNode[] {
  const roots: StoragePathNode[] = [];
  const byKey = new Map<string, StoragePathNode>();
  for (const item of items) {
    let siblings = roots;
    let node: StoragePathNode | undefined;
    for (const label of splitName(item.name)) {
      const key: string = `${node?.key ?? ""}/${fold(label)}`;
      let next = byKey.get(key);
      if (!next) {
        const fullName: string = node ? `${node.fullName}/${label}` : label;
        next = { key, label, fullName, own: [], children: [], ids: [], documentCount: 0 };
        byKey.set(key, next);
        siblings.push(next);
      }
      node = next;
      siblings = next.children;
    }
    node!.own.push(item);
  }

  const names = new Intl.Collator(language, { numeric: true, sensitivity: "base" });
  const finish = (nodes: StoragePathNode[]) => {
    nodes.sort((a, b) => names.compare(a.label, b.label));
    for (const node of nodes) {
      finish(node.children);
      Object.assign(node, contentsOf(node));
    }
  };
  finish(roots);
  return roots;
}

/**
 * The part of the tree that matches: a match with all it holds, and the way to it.
 * A folder that is only on the way stands for the matches in it and nothing else,
 * so that ticking it never selects what the search leaves out.
 */
export function searchTree(nodes: readonly StoragePathNode[], query: string): StoragePathNode[] {
  const wanted = fold(query);
  return nodes.flatMap((node) => {
    // With a slash it is a longer piece of the name that is wanted.
    const text = wanted.includes("/") ? node.fullName : node.label;
    if (fold(text).includes(wanted)) return [node];
    const kept = { own: [], children: searchTree(node.children, wanted) };
    return kept.children.length > 0 ? [{ ...node, ...kept, ...contentsOf(kept) }] : [];
  });
}

/** Every node, each before what is inside it. */
export function flattenTree(
  nodes: readonly StoragePathNode[],
  parent?: string,
): (StoragePathNode & { parent?: string })[] {
  return nodes.flatMap((node) => [{ ...node, parent }, ...flattenTree(node.children, node.key)]);
}

export type StoragePathChoice =
  | { kind: "folder"; node: StoragePathNode }
  | { kind: "path"; id: number };

/** The selected ids in as few words as possible: a folder that is in it completely is one choice. */
export function summarizeSelection(
  nodes: readonly StoragePathNode[],
  selected: ReadonlySet<number>,
): StoragePathChoice[] {
  return nodes.flatMap((node): StoragePathChoice[] => {
    if (node.children.length > 0 && node.ids.every((id) => selected.has(id))) {
      return [{ kind: "folder", node }];
    }
    return [
      ...node.own.filter(({ id }) => selected.has(id)).map(({ id }) => ({ kind: "path" as const, id })),
      ...summarizeSelection(node.children, selected),
    ];
  });
}
