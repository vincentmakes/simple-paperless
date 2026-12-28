import {
  buildGroupedRows,
  glueGroups,
  gridRowId,
  headerRowId,
  NOT_SET_KEY,
  type GroupAxis,
  type GroupedRow,
} from "./rowGrouping";

interface Row {
  id: number;
  title: string;
  tags: string[];
}
const row = (id: number, title: string, ...tags: string[]): Row => ({ id, title, tags });
const rows = [
  row(1, "c", "home", "work"),
  row(2, "a"),
  row(3, "b", "work"),
  row(4, "d", "ghost", "home", "home"),
];
const axis: GroupAxis<Row> = {
  key: "tags",
  label: "Tags",
  notSetLabel: "No tags",
  groupKeysOf: (r) => r.tags,
  vocab: [
    { key: "work", label: "Work", color: "red" },
    { key: "empty", label: "Empty" },
    { key: "home", label: "Home" },
  ],
  strayLabel: (key) => `? ${key}`,
};
const OPEN = new Set<string>();
const ids = (list: GroupedRow<Row>[]) => list.map(gridRowId);
const headers = (list: GroupedRow<Row>[]) => list.flatMap((r) => (r.__group ? [r.__group] : []));

it("leaves the rows alone without an axis", () => {
  expect(buildGroupedRows(rows, null, OPEN)).toBe(rows);
  expect(gridRowId(rows[0])).toBe("1");
});

it("puts the rows without a value last where the axis says so", () => {
  const list = headers(buildGroupedRows(rows, { ...axis, notSetLast: true }, OPEN));
  expect(list.map(({ key }) => key)).toEqual(["work", "home", "ghost", NOT_SET_KEY]);
  // The colours go by the place in the vocabulary, which is the same.
  const first = headers(buildGroupedRows(rows, axis, OPEN));
  expect(list.map(({ color }) => color)).toEqual([...first.slice(1), first[0]].map(({ color }) => color));
});

it("shows a row under each of its keys, once per key, with unique ids", () => {
  const list = buildGroupedRows(rows, axis, OPEN);
  expect(ids(list)).toEqual([
    headerRowId("tags", NOT_SET_KEY),
    `${NOT_SET_KEY}:2`,
    headerRowId("tags", "work"),
    "work:1",
    "work:3",
    headerRowId("tags", "home"),
    "home:1",
    "home:4",
    headerRowId("tags", "ghost"),
    "ghost:4",
  ]);
  expect(new Set(ids(list)).size).toBe(list.length);
});

it("orders groups: not set, vocabulary, strays; leaves empty ones out", () => {
  const groups = headers(buildGroupedRows(rows, axis, OPEN));
  expect(groups.map((g) => [g.label, g.count, g.index])).toEqual([
    ["No tags", 1, 0],
    ["Work", 2, 1],
    ["Home", 2, 2],
    ["? ghost", 1, 3],
  ]);
  expect(groups[0].color).toBeUndefined();
  expect(groups[1].color).toBe("red");
  expect(groups[2].color).toMatch(/^#/);
  expect(groups[3].color).toBeUndefined();
});

it("treats an empty key as not set", () => {
  const list = buildGroupedRows([row(9, "x", "")], axis, OPEN);
  expect(headers(list)[0].key).toBe(NOT_SET_KEY);
});

it("keeps the header, its count and its members' ids when collapsed", () => {
  const list = buildGroupedRows(rows, axis, new Set(["work"]));
  expect(ids(list)).not.toContain("work:1");
  const work = headers(list)[1];
  expect(work).toMatchObject({ collapsed: true, count: 2, selectableIds: [1, 3] });
});

it("counts every member but only selects the selectable ones", () => {
  const list = buildGroupedRows(rows, axis, OPEN, (r) => r.id !== 3);
  expect(headers(list)[1]).toMatchObject({ count: 2, selectableIds: [1] });
});

it("hands out the same instance again, until the row itself is another", () => {
  const find = (source: Row[]) =>
    buildGroupedRows(source, axis, OPEN).find((r) => r.__rowId === "work:1");
  expect(find(rows)).toBe(find(rows));
  expect(find([{ ...rows[0] }])).not.toBe(find(rows));
});

describe.each([1, -1])("glueGroups after a sort (direction %i)", (direction) => {
  it("puts each header on top of its members and keeps the groups' order", () => {
    const nodes = buildGroupedRows(rows, axis, OPEN)
      .map((data) => ({ data }))
      .sort((a, b) => direction * a.data.title.localeCompare(b.data.title));
    glueGroups(nodes);
    const work = direction === 1 ? ["work:3", "work:1"] : ["work:1", "work:3"];
    const home = direction === 1 ? ["home:1", "home:4"] : ["home:4", "home:1"];
    expect(ids(nodes.map((n) => n.data))).toEqual([
      headerRowId("tags", NOT_SET_KEY),
      `${NOT_SET_KEY}:2`,
      headerRowId("tags", "work"),
      ...work,
      headerRowId("tags", "home"),
      ...home,
      headerRowId("tags", "ghost"),
      "ghost:4",
    ]);
  });
});
