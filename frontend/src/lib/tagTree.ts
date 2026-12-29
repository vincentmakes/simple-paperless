/**
 * Nested tags: a tag can have a parent, and the server lists them flat, each with the
 * id of its parent. This is the tree of them, and the one place that knows what follows
 * from it for the tags of a document.
 */
import type { Tag } from "@/types";
import { fold, PATH_SEPARATOR, pruneTree, type TreeNode } from "./tree";

/** The limit of Paperless-ngx. A tag without a parent is level 1. */
export const MAX_TAG_LEVELS = 5;

export interface TagNode extends TreeNode<TagNode> {
  tag: Tag;
}

/** Inbox tags first, then by name. The list arrives sorted by name. */
export const inboxFirst = (tags: readonly Tag[]): Tag[] => [
  ...tags.filter((tag) => tag.is_inbox_tag),
  ...tags.filter((tag) => !tag.is_inbox_tag),
];

/** Whether a document with these tags is in the inbox. */
export const isInInbox = (tags: readonly number[], inboxTagIds: readonly number[]): boolean =>
  inboxTagIds.some((id) => tags.includes(id));

export interface TagTree {
  /**
   * Siblings are in the order of `inboxFirst`, where one that has an inbox tag
   * below it counts as such.
   */
  roots: readonly TagNode[];
  /** Every tag, each before those below it. */
  nodes: readonly TagNode[];
  /** Some tag has a parent. Without one, nothing of nested tags is to be seen. */
  nested: boolean;
  node: (id: number) => TagNode | undefined;
  /** The tags above this one, the outermost first. */
  above: (id: number) => readonly number[];
  /** The tags below this one, at any depth. */
  below: (id: number) => readonly number[];
  /**
   * The order of tags wherever chips stand in a row: that of a walk through the tree, so
   * a parent is right before those below it. Without parents: inbox first, then by name.
   * Tags that are not in the list come last.
   */
  sort: (ids: readonly number[]) => number[];
  /** Those that have none of the others below them. */
  deepest: (ids: readonly number[]) => number[];
  /** These tags and all above them: what a document that is given them ends up with. */
  withAbove: (ids: Iterable<number>) => number[];
  /** These tags and all below them: what a document loses that is deprived of them. */
  withBelow: (ids: Iterable<number>) => number[];
  /**
   * The tags of a document after some are removed and then others added, as Paperless-ngx
   * will have it: removing one removes those below it, adding one adds those above it. The
   * server does that by itself; the user is to see it before the answer is there.
   */
  change: (
    current: readonly number[],
    change: { add?: Iterable<number>; remove?: Iterable<number> },
  ) => number[];
  /** The inbox tags. Components ask `useInboxTagIds`, which minds the permission. */
  inbox: readonly number[];
  /**
   * What a document lost because its inbox tags were taken off: those, and tags below them. Other
   * tags may be missing from `after` too, if someone else has removed them meanwhile.
   */
  goneWithInbox: (before: readonly number[], after: readonly number[]) => number[];
  /** What can be the parent of this tag, or of a new one: not itself, not below it, not too deep. */
  parentsFor: (id: number | null) => readonly TagNode[];
}

function makeTagTree(tags: readonly Tag[]): TagTree {
  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  const above = new Map<number, number[]>();
  for (const { id } of tags) {
    let line: number[] = [];
    // A parent that the list lacks is one this user may not see: the tag is at the top then.
    for (let up = byId.get(id)!.parent; up !== null && byId.has(up); up = byId.get(up)!.parent) {
      if (up === id || line.includes(up)) {
        // A circle, which the server does not allow. Nobody in it is above the others.
        line = [];
        break;
      }
      line.unshift(up);
    }
    above.set(id, line);
  }
  const below = new Map<number, number[]>(tags.map(({ id }) => [id, []]));
  for (const [id, line] of above) for (const up of line) below.get(up)!.push(id);

  const childrenOf = new Map<number | undefined, Tag[]>();
  for (const tag of tags) {
    const parent = above.get(tag.id)!.at(-1);
    const siblings = childrenOf.get(parent);
    if (siblings) siblings.push(tag);
    else childrenOf.set(parent, [tag]);
  }
  const holdsInbox = (tag: Tag) =>
    tag.is_inbox_tag || below.get(tag.id)!.some((id) => byId.get(id)!.is_inbox_tag);
  const nodeById = new Map<number, TagNode>();
  const nodes: TagNode[] = [];
  const nodesIn = (parent?: TagNode): TagNode[] => {
    const siblings = childrenOf.get(parent?.tag.id) ?? [];
    return [...siblings.filter(holdsInbox), ...siblings.filter((tag) => !holdsInbox(tag))].map((tag) => {
      const node: TagNode = {
        key: `/${tag.id}`,
        label: tag.name,
        fullName: parent ? `${parent.fullName}${PATH_SEPARATOR}${tag.name}` : tag.name,
        children: [],
        tag,
      };
      nodeById.set(tag.id, node);
      nodes.push(node);
      node.children = nodesIn(node);
      return node;
    });
  };
  const roots = nodesIn();

  const position = new Map(nodes.map(({ tag }, i) => [tag.id, i]));
  const aboveOf = (id: number) => above.get(id) ?? [];
  const belowOf = (id: number) => below.get(id) ?? [];
  const withAbove = (ids: Iterable<number>) => [
    ...new Set([...ids].flatMap((id) => [...aboveOf(id), id])),
  ];
  const withBelow = (ids: Iterable<number>) => [
    ...new Set([...ids].flatMap((id) => [id, ...belowOf(id)])),
  ];
  /** How many levels there are below a tag. */
  const height = (id: number) =>
    Math.max(0, ...belowOf(id).map((other) => aboveOf(other).length - aboveOf(id).length));

  const inbox = tags.filter((tag) => tag.is_inbox_tag).map(({ id }) => id);
  const inboxAndBelow = new Set(withBelow(inbox));

  /** The parent of the outermost tag that can be seen, if there is one that cannot. */
  const hiddenAbove = (id: number) => {
    const parent = byId.get(aboveOf(id)[0] ?? id)?.parent ?? null;
    return parent !== null && !byId.has(parent) ? parent : null;
  };

  return {
    roots,
    nodes,
    nested: roots.length < nodes.length,
    node: (id) => nodeById.get(id),
    above: aboveOf,
    below: belowOf,
    sort: (ids) =>
      [...ids].sort(
        (a, b) => (position.get(a) ?? Infinity) - (position.get(b) ?? Infinity) || a - b,
      ),
    deepest: (ids) => {
      // By the parent itself too: it can be on a document although the user may not see it.
      const inner = new Set(ids.flatMap((id) => [...aboveOf(id), hiddenAbove(id)]));
      return ids.filter((id) => !inner.has(id));
    },
    withAbove,
    withBelow,
    change: (current, { add = [], remove = [] }) => {
      const removed = new Set(withBelow(remove));
      return withAbove([...current.filter((id) => !removed.has(id)), ...add]);
    },
    inbox,
    goneWithInbox: (before, after) =>
      before.filter((id) => inboxAndBelow.has(id) && !after.includes(id)),
    parentsFor: (id) => {
      const levels = 1 + (id === null ? 0 : height(id));
      const not = new Set(id === null ? [] : withBelow([id]));
      return nodes.filter(
        ({ tag }) => !not.has(tag.id) && aboveOf(tag.id).length + 1 + levels <= MAX_TAG_LEVELS,
      );
    },
  };
}

const trees = new WeakMap<readonly Tag[], TagTree>();

/** The tree of a list of tags. The same list has the same tree: a cell can ask for it. */
export function tagTree(tags: readonly Tag[]): TagTree {
  let tree = trees.get(tags);
  if (!tree) trees.set(tags, (tree = makeTagTree(tags)));
  return tree;
}

/** The tags whose name contains `query`, with all below them, and the way to them. */
export function searchTags(nodes: readonly TagNode[], query: string): TagNode[] {
  const wanted = fold(query);
  return pruneTree(nodes, ({ label }) => fold(label).includes(wanted));
}
