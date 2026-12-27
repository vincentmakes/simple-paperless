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
 */
import { categoricalColor } from "@/theme/tokens";

/** The group of the rows without a value on the axis. Always the first one. */
export const NOT_SET_KEY = "__not_set__";

export interface GroupVocabEntry {
  key: string;
  label: string;
  /** The value's own colour. Without one it gets a categorical colour by position. */
  color?: string;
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
}

export interface GroupInfo {
  axis: string;
  key: string;
  label: string;
  /** Unset for the "Not set" group and for keys that are not in the vocabulary. */
  color?: string;
  count: number;
  /** What the header's checkbox selects: the members that can be selected. */
  selectableIds: number[];
  collapsed: boolean;
  /** Position among the groups on screen. */
  index: number;
}

export type GroupedRow<T> = T & {
  __rowId?: string;
  __groupKey?: string;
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

function instanceIn<T extends { id: number }>(row: T, key: string): GroupedRow<T> {
  let byKey = instances.get(row);
  if (!byKey) instances.set(row, (byKey = new Map()));
  let instance = byKey.get(key) as GroupedRow<T> | undefined;
  if (!instance) {
    instance = { ...row, __rowId: `${key}:${row.id}`, __groupKey: key };
    byKey.set(key, instance);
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

/** "Not set", then the vocabulary, then keys nobody knows in first-seen order. */
function groupOrder<T>(axis: GroupAxis<T>, present: Iterable<string>): GroupVocabEntry[] {
  const order: GroupVocabEntry[] = [
    { key: NOT_SET_KEY, label: axis.notSetLabel },
    ...axis.vocab.map((entry, i) => ({ ...entry, color: entry.color ?? categoricalColor(i) })),
  ];
  const known = new Set(order.map((entry) => entry.key));
  for (const key of present) {
    if (!known.has(key)) order.push({ key, label: axis.strayLabel?.(key) ?? key });
  }
  return order;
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
    out.push({
      ...members[0],
      __rowId: headerRowId(axis.key, key),
      __groupKey: key,
      __group: info,
    });
    if (!info.collapsed) for (const member of members) out.push(instanceIn(member, key));
  }
  return out;
}

/**
 * Put a sorted list back into groups, in place. The grid sorts header rows
 * among the members; this returns each header to the top of its group. The
 * members keep the order the sort gave them, the groups keep their own.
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
