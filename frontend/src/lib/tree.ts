/** What the trees of this app have in common: storage paths as folders, and nested tags. */

export interface TreeNode<N> {
  /** Unique in the tree, and never mistaken for an id. */
  key: string;
  label: string;
  /** The labels from the top down to this one. */
  fullName: string;
  children: N[];
}

/** Between a name and what is inside it, where it is no part of the name. */
export const PATH_SEPARATOR = " › ";

/** Text as it is compared: case, and how an accent is stored, make no difference. */
export const fold = (text: string) => text.normalize("NFC").toLowerCase();

/** Every node, each before what is inside it. */
export function flattenTree<N extends TreeNode<N>>(
  nodes: readonly N[],
  parent?: string,
): (N & { parent?: string })[] {
  return nodes.flatMap((node) => [{ ...node, parent }, ...flattenTree(node.children, node.key)]);
}

/**
 * The part of the tree that matches: a match with all it holds, and the way to it.
 * `onTheWay` makes what a node that does not match itself is, given its children that are left.
 */
export function pruneTree<N extends TreeNode<N>>(
  nodes: readonly N[],
  matches: (node: N) => boolean,
  onTheWay: (node: N, children: N[]) => N = (node, children) => ({ ...node, children }),
): N[] {
  return nodes.flatMap((node) => {
    if (matches(node)) return [node];
    const children = pruneTree(node.children, matches, onTheWay);
    return children.length > 0 ? [onTheWay(node, children)] : [];
  });
}
