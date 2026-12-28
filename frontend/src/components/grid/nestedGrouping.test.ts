import {
  allGroupKeys,
  buildGroupedRows,
  glueGroups,
  gridRowId,
  type GroupAxis,
  type GroupedRow,
} from "./rowGrouping";

interface Row {
  id: number;
  title: string;
  in: string[];
}
const row = (id: number, title: string, ...groups: string[]): Row => ({ id, title, in: groups });
const rows = [
  row(1, "d", "home"),
  row(2, "c", "power"),
  row(3, "b", "home"),
  row(4, "a", "bank"),
  row(5, "e"),
  row(6, "f", "ghost"),
  row(7, "g", "power"),
];
const axis: GroupAxis<Row> = {
  key: "place",
  label: "Place",
  notSetLabel: "Nowhere",
  nested: true,
  groupKeysOf: (r) => r.in,
  strayLabel: () => "Hidden",
  vocab: [
    { key: "finance", label: "Finance" },
    { key: "bank", label: "Bank", parent: "finance" },
    { key: "taxes", label: "Taxes", parent: "finance" },
    { key: "home", label: "Home" },
    { key: "utilities", label: "Utilities", parent: "home" },
    { key: "power", label: "Power", parent: "utilities" },
  ],
};
const build = (...collapsed: string[]) => buildGroupedRows(rows, axis, new Set(collapsed));
/** Headers as "label", members as their id, both moved in by their level. */
const outline = (list: GroupedRow<Row>[]) =>
  list.map(({ __group: g, id }) => (g ? `${"  ".repeat(g.ancestors!.length)}${g.label} ${g.count}` : `${id}`));
const header = (list: GroupedRow<Row>[], key: string) => list.find((r) => r.__group?.key === key)!.__group!;

it("lists a folder's own rows before its sub-folders, and leaves empty ones out", () => {
  expect(outline(build())).toEqual([
    "Nowhere 1", "5",
    "Finance 1", "  Bank 1", "4",
    "Home 4", "1", "3", "  Utilities 2", "    Power 2", "2", "7",
    "Hidden 1", "6",
  ]);
});

it("tells each header where it is", () => {
  const list = build();
  expect(header(list, "power")).toMatchObject({
    ancestors: [{ key: "home", label: "Home" }, { key: "utilities", label: "Utilities" }],
    folder: true,
  });
  expect(header(list, "ghost")).toMatchObject({ ancestors: [], folder: false });
  // Folders are told apart by their place, not by colour.
  expect(list.every((r) => !r.__group?.color)).toBe(true);
});

it("hides everything below a collapsed folder, and keeps its count and ids", () => {
  const list = build("home", "ghost");
  expect(outline(list)).toEqual([
    "Nowhere 1", "5", "Finance 1", "  Bank 1", "4", "Home 4", "Hidden 1",
  ]);
  expect(header(list, "home")).toMatchObject({ collapsed: true, selectableIds: [1, 3, 2, 7] });
  expect(outline(build("utilities"))).not.toContain("    Power 2");
});

it("selects what can be selected below, each row once", () => {
  const twice = [row(1, "a", "home", "power"), row(2, "b", "power")];
  const list = buildGroupedRows(twice, axis, new Set(), (r) => r.id !== 2);
  expect(header(list, "home")).toMatchObject({ count: 2, selectableIds: [1] });
  expect(new Set(list.map(gridRowId)).size).toBe(list.length);
});

it("knows every group, those inside collapsed ones too", () => {
  expect(allGroupKeys(rows, axis)).toEqual([
    "__not_set__", "finance", "bank", "home", "utilities", "power", "ghost",
  ]);
  expect(allGroupKeys(rows, null)).toEqual([]);
  expect(outline(build(...allGroupKeys(rows, axis)))).toEqual([
    "Nowhere 1", "Finance 1", "Home 4", "Hidden 1",
  ]);
});

describe("with the rows without a value last", () => {
  const last = { ...axis, notSetLast: true };
  const keys = (list: GroupedRow<Row>[]) => list.flatMap((r) => (r.__group ? [r.__group.key] : []));

  it("puts them after every folder and after unknown keys, collapsed or not", () => {
    const list = buildGroupedRows(rows, last, new Set());
    expect(outline(list)).toEqual([
      "Finance 1", "  Bank 1", "4",
      "Home 4", "1", "3", "  Utilities 2", "    Power 2", "2", "7",
      "Hidden 1", "6",
      "Nowhere 1", "5",
    ]);
    expect(header(list, "__not_set__")).toMatchObject({ ancestors: [], folder: false, selectableIds: [5] });
    const all = allGroupKeys(rows, last);
    expect(all).toEqual(["finance", "bank", "home", "utilities", "power", "ghost", "__not_set__"]);
    expect(outline(buildGroupedRows(rows, last, new Set(all)))).toEqual([
      "Finance 1", "Home 4", "Hidden 1", "Nowhere 1",
    ]);
  });

  it.each([1, -1])("keeps them there after a sort (direction %i)", (direction) => {
    const list = buildGroupedRows(rows, last, new Set());
    const nodes = list
      .map((data) => ({ data }))
      .sort((a, b) => direction * a.data.title.localeCompare(b.data.title));
    glueGroups(nodes);
    expect(keys(nodes.map((n) => n.data))).toEqual(keys(list));
    expect(nodes.at(-1)!.data.id).toBe(5);
  });
});

it("hands out the same instances when a folder is collapsed", () => {
  const find = (list: GroupedRow<Row>[]) => list.find((r) => gridRowId(r) === "power:2");
  expect(find(build())).toBeDefined();
  expect(find(build("finance"))).toBe(find(build()));
});

it("takes an entry whose parent is unknown for one at the top", () => {
  const orphan = { ...axis, vocab: [{ key: "bank", label: "Bank", parent: "gone" }] };
  expect(header(buildGroupedRows(rows, orphan, new Set()), "bank").ancestors).toEqual([]);
});

it.each([1, -1])("keeps the tree in order after a sort (direction %i)", (direction) => {
  const nodes = build()
    .map((data) => ({ data }))
    .sort((a, b) => direction * a.data.title.localeCompare(b.data.title));
  glueGroups(nodes);
  const [home, power] = direction === 1 ? [["3", "1"], ["2", "7"]] : [["1", "3"], ["7", "2"]];
  expect(outline(nodes.map((n) => n.data))).toEqual([
    "Nowhere 1", "5",
    "Finance 1", "  Bank 1", "4",
    "Home 4", ...home, "  Utilities 2", "    Power 2", ...power,
    "Hidden 1", "6",
  ]);
});

it("tells each member how deep its group is, and one in several groups in each", () => {
  const levels = (list: GroupedRow<Row>[]) =>
    list.flatMap((r) => (r.__group ? [] : [[r.__groupKey, r.id, r.__level]]));
  expect(levels(build())).toEqual([
    ["__not_set__", 5, 0], ["bank", 4, 1], ["home", 1, 0], ["home", 3, 0],
    ["power", 2, 2], ["power", 7, 2], ["ghost", 6, 0],
  ]);
  const twice = [row(1, "a", "home", "power")];
  expect(levels(buildGroupedRows(twice, axis, new Set()))).toEqual([["home", 1, 0], ["power", 1, 2]]);
  expect(levels(buildGroupedRows(rows, { ...axis, nested: false }, new Set())).every(([, , level]) => level === undefined)).toBe(true);
});

it("has other rows than a flat axis in the groups that both have, or the grid would not draw them anew", () => {
  const members = (list: GroupedRow<Row>[]) => list.filter((r) => !r.__group && [5, 6].includes(r.id)).map(gridRowId);
  const flat = members(buildGroupedRows(rows, { ...axis, nested: false }, new Set()));
  expect(flat).toHaveLength(2);
  expect(members(build()).filter((id) => flat.includes(id))).toEqual([]);
});

it("gives a header its colour in place of a folder only where the groups are pills", () => {
  const colored = { ...axis, vocab: axis.vocab.map((entry) => ({ ...entry, color: "#123456" })) };
  const homeOf = (pills: boolean) => header(buildGroupedRows(rows, { ...colored, pills }, new Set()), "home");
  expect(homeOf(true)).toMatchObject({ color: "#123456", folder: false });
  expect(homeOf(false)).toMatchObject({ color: undefined, folder: true });
});
