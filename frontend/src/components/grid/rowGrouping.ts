/**
 * Row grouping for AG Grid Community, which has none of its own.
 *
 * A grouped grid is fed one flat list: a header row, the members of that
 * group, the next header row, … Header rows are drawn full width. This file is
 * the part that needs neither React nor a grid; `useRowGrouping` wires it up.
 *
 * An axis can give a row several keys. The row then appears once per group, as
 * a separate *instance*: a copy that knows its group and has a row id of its
 * own, because AG Grid needs every row id to be unique.
 *
 * A header row is a copy of one of its members, marked with `__group`. Column
 * getters and sort comparators run over every row, so a header has to look
 * like one.
 *
 * The groups of an axis can be nested. A group then lists its own members
 * first and its sub-groups after them: members after a sub-group would read as
 * belonging to that one.
 */
import { categoricalColor } from "@/theme/tokens";

/** The group of the rows without a value on the axis. The first one, unless the axis has `notSetLast`. */
export const NOT_SET_KEY = "__not_set__";

export interface GroupVocabEntry {
  key: string;
  label: string;
  /** The value's own colour. Without one it gets a categorical colour by position. */
  color?: string;
  /** On a nested axis: the key of the group this one is in. It must be in the vocabulary. */
  parent?: string;
}

/** One way to group a grid. */
export interface GroupAxis<T> {
  /** Stable id: stored in preferences and part of the header rows' ids. */
  key: string;
  label: string;
  notSetLabel: string;
  /** The groups a row belongs to; none puts it into the "Not set" group. */
  groupKeysOf: (row: T) => readonly string[];
  /** The known groups, in the order they are shown whatever the sort. */
  vocab: readonly GroupVocabEntry[];
  /** Label of a key that is not in `vocab`. Default: the key. */
  strayLabel?: (key: string) => string;
  /**
   * The vocabulary is a tree of folders. Siblings keep the order they have in
   * it, and a folder is shown as soon as there is a row anywhere below it.
   */
  nested?: boolean;
  /**
   * On a nested axis: the groups are values with a colour of their own, not folders. Their
   * headers keep the pill they have on a flat axis, in place of a folder icon.
   */
  pills?: boolean;
  /** Rows without a value come after all other groups, not before them. */
  notSetLast?: boolean;
}

export interface GroupInfo {
  axis: string;
  key: string;
  label: string;
  /** Unset for folders, the "Not set" group and keys that are not in the vocabulary. */
  color?: string;
  count: number;
  /** What the header's checkbox selects: the members that can be selected. */
  selectableIds: number[];
  collapsed: boolean;
  /** Position among the groups on screen. */
  index: number;
  /** Only on a nested axis: the groups this one is in, the outermost first. */
  ancestors?: readonly { key: string; label: string }[];
  /** Only on a nested axis without `pills`: a group of the tree, not "Not set" or an unknown key. */
  folder?: boolean;
}

export type GroupedRow<T> = T & {
  __rowId?: string;
  __groupKey?: string;
  /** Only on the members of a nested axis: how many groups their own one is in. */
  __level?: number;
  /** Only on header rows. */
  __group?: GroupInfo;
};

/** The id AG Grid knows a row by. */
export function gridRowId(row: GroupedRow<{ id: number }>): string {
  return row.__rowId ?? String(row.id);
}

export const headerRowId = (axis: string, key: string) => `header:${axis}:${key}`;

// Collapsing a group rebuilds the list. Handing out the same instance again
// tells the grid that nothing about that row changed.
const instances = new WeakMap<object, Map<string, object>>();

function instanceIn<T extends { id: number }>(
  row: T,
  key: string,
  level?: number,
  rowId = `${key}:${row.id}`,
): GroupedRow<T> {
  let byId = instances.get(row);
  if (!byId) instances.set(row, (byId = new Map()));
  let instance = byId.get(rowId) as GroupedRow<T> | undefined;
  if (!instance || instance.__level !== level) {
    instance = { ...row, __rowId: rowId, __groupKey: key };
    if (level !== undefined) instance.__level = level;
    byId.set(rowId, instance);
  }
  return instance;
}

function bucketsOf<T>(rows: readonly T[], axis: GroupAxis<T>): Map<string, T[]> {
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const keys = new Set(axis.groupKeysOf(row).filter((key) => key !== ""));
    if (keys.size === 0) keys.add(NOT_SET_KEY);
    for (const key of keys) {
      const bucket = buckets.get(key);
      if (bucket) bucket.push(row);
      else buckets.set(key, [row]);
    }
  }
  return buckets;
}

/** The vocabulary, then keys nobody knows in first-seen order; "Not set" before or after them all. */
function groupOrder<T>(axis: GroupAxis<T>, present: Iterable<string>): GroupVocabEntry[] {
  const order: GroupVocabEntry[] = axis.vocab.map((entry, i) => ({
    ...entry,
    color: entry.color ?? categoricalColor(i),
  }));
  const known = new Set([NOT_SET_KEY, ...order.map((entry) => entry.key)]);
  for (const key of present) {
    if (!known.has(key)) order.push({ key, label: axis.strayLabel?.(key) ?? key });
  }
  const notSet = { key: NOT_SET_KEY, label: axis.notSetLabel };
  return axis.notSetLast ? [...order, notSet] : [notSet, ...order];
}

function headerRow<T>(member: T, info: GroupInfo): GroupedRow<T> {
  return {
    ...member,
    __rowId: headerRowId(info.axis, info.key),
    __groupKey: info.key,
    __group: info,
  };
}

/**
 * The same for a nested axis. A folder counts and selects every row below it,
 * each one once, and a collapsed one hides all that is below.
 */
function buildNestedRows<T extends { id: number }>(
  axis: GroupAxis<T>,
  buckets: ReadonlyMap<string, T[]>,
  collapsed: ReadonlySet<string>,
  isSelectable: (row: T) => boolean,
): GroupedRow<T>[] {
  const order = groupOrder(axis, buckets.keys());
  const inTree = new Set(axis.vocab.map((entry) => entry.key));
  const childrenOf = new Map<string | undefined, GroupVocabEntry[]>();
  for (const entry of order) {
    const parent = entry.parent !== undefined && inTree.has(entry.parent) ? entry.parent : undefined;
    const siblings = childrenOf.get(parent);
    if (siblings) siblings.push(entry);
    else childrenOf.set(parent, [entry]);
  }

  const membersBelow = new Map<string, T[]>();
  const collect = ({ key }: GroupVocabEntry): T[] => {
    const own = buckets.get(key) ?? [];
    const lists = (childrenOf.get(key) ?? []).map(collect).filter((list) => list.length > 0);
    const all = lists.length === 0 ? own : [...new Set([own, ...lists].flat())];
    membersBelow.set(key, all);
    return all;
  };

  const out: GroupedRow<T>[] = [];
  let index = 0;
  const add = (entry: GroupVocabEntry, ancestors: readonly { key: string; label: string }[]) => {
    const { key, label, color } = entry;
    const members = membersBelow.get(key)!;
    if (members.length === 0) return;
    const isCollapsed = collapsed.has(key);
    out.push(
      headerRow(members[0], {
        axis: axis.key,
        key,
        label,
        color: axis.pills ? color : undefined,
        count: members.length,
        selectableIds: members.filter(isSelectable).map((member) => member.id),
        collapsed: isCollapsed,
        index: index++,
        ancestors,
        folder: !axis.pills && inTree.has(key),
      }),
    );
    if (isCollapsed) return;
    for (const member of buckets.get(key) ?? []) {
      // A flat axis may have this group too ("Not set"). With the same id the grid would take it
      // for the same row, and leave its cells, and on a phone its height, as they were there.
      const rowId = inTree.has(key) ? undefined : `${key}/:${member.id}`;
      out.push(instanceIn(member, key, ancestors.length, rowId));
    }
    const inside = [...ancestors, { key, label }];
    for (const child of childrenOf.get(key) ?? []) add(child, inside);
  };
  const roots = childrenOf.get(undefined) ?? [];
  roots.forEach(collect);
  roots.forEach((entry) => add(entry, []));
  return out;
}

/** Every group there is for these rows, those inside a collapsed one included. */
export function allGroupKeys<T extends { id: number }>(
  rows: readonly T[],
  axis: GroupAxis<T> | null,
): string[] {
  if (!axis) return [];
  return buildGroupedRows(rows, axis, new Set()).flatMap((r) => (r.__group ? [r.__group.key] : []));
}

/**
 * The rows to give the grid: per group with members one header row, followed
 * by the members unless the group is collapsed. Without an axis, `rows` itself.
 */
export function buildGroupedRows<T extends { id: number }>(
  rows: readonly T[],
  axis: GroupAxis<T> | null,
  collapsed: ReadonlySet<string>,
  isSelectable: (row: T) => boolean = () => true,
): GroupedRow<T>[] {
  if (!axis) return rows as GroupedRow<T>[];
  const buckets = bucketsOf(rows, axis);
  if (axis.nested) return buildNestedRows(axis, buckets, collapsed, isSelectable);
  const out: GroupedRow<T>[] = [];
  let index = 0;
  for (const { key, label, color } of groupOrder(axis, buckets.keys())) {
    const members = buckets.get(key);
    if (!members) continue;
    const info: GroupInfo = {
      axis: axis.key,
      key,
      label,
      color,
      count: members.length,
      selectableIds: members.filter(isSelectable).map((member) => member.id),
      collapsed: collapsed.has(key),
      index: index++,
    };
    out.push(headerRow(members[0], info));
    if (!info.collapsed) for (const member of members) out.push(instanceIn(member, key));
  }
  return out;
}

/**
 * Put a sorted list back into groups, in place. The grid sorts header rows
 * among the members; this returns each header to the top of its group. The
 * members keep the order the sort gave them, the groups keep their own. On a
 * nested axis that is the order of `index`, which goes down into each folder.
 */
export function glueGroups<N extends { data?: GroupedRow<unknown> }>(nodes: N[]): void {
  const groups = new Map<string, { header?: N; leaves: N[] }>();
  for (const node of nodes) {
    const row = node.data as { __groupKey?: string; __group?: GroupInfo } | undefined;
    const key = row?.__groupKey ?? "";
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { leaves: [] }));
    if (row?.__group) group.header = node;
    else group.leaves.push(node);
  }
  const position = ({ header }: { header?: N }) =>
    (header?.data as { __group?: GroupInfo } | undefined)?.__group?.index ?? Infinity;
  const ordered = [...groups.values()].sort((a, b) => {
    const [pa, pb] = [position(a), position(b)];
    return pa === pb ? 0 : pa - pb;
  });
  let i = 0;
  for (const { header, leaves } of ordered) {
    if (header) nodes[i++] = header;
    for (const leaf of leaves) nodes[i++] = leaf;
  }
}
