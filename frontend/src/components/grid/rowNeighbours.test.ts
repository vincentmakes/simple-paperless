import type { GridApi } from "ag-grid-community";
import { buildGroupedRows, type GroupAxis } from "./rowGrouping";
import { displayedNode, firstDisplayed, instanceOf, neighbour, positionOf, type RowPosition } from "./rowNeighbours";

interface Row {
  id: number;
  tags: string[];
}
const ROWS: Row[] = [
  { id: 1, tags: ["bank"] },
  { id: 2, tags: ["bank", "car"] },
  { id: 3, tags: ["car", "home"] },
];
const AXIS: GroupAxis<Row> = {
  key: "tags",
  label: "Tags",
  notSetLabel: "None",
  groupKeysOf: (row) => row.tags,
  vocab: ["bank", "car", "home"].map((key) => ({ key, label: key })),
};

/** What the grid answers for the list it was given: bank 1 2, car 2 3, home 3. */
function grid(axis: GroupAxis<Row> | null, collapsed: string[] = []) {
  const nodes = buildGroupedRows(ROWS, axis, new Set(collapsed)).map((data, rowIndex) => ({
    data,
    rowIndex,
  }));
  return {
    getRowNode: (id: string) => nodes.find(({ data }) => positionOf(data).rowId === id),
    getDisplayedRowAtIndex: (i: number) => nodes[i],
    getDisplayedRowCount: () => nodes.length,
  } as unknown as GridApi;
}
const at = (id: number, group?: string): RowPosition => ({ id, rowId: group ? `${group}:${id}` : `${id}` });
const go = (api: GridApi, from: RowPosition, step: 1 | -1) => {
  const data = neighbour<Row>(api, from, step)?.data;
  return data ? positionOf(data).rowId : null;
};

it("goes through a plain list, and stops at its ends", () => {
  const api = grid(null);
  expect([go(api, at(1), 1), go(api, at(2), -1)]).toEqual(["2", "1"]);
  expect([go(api, at(1), -1), go(api, at(3), 1)]).toEqual([null, null]);
});

it("steps over headers, from the very row that is shown", () => {
  const api = grid(AXIS);
  expect(go(api, at(3, "car"), -1)).toBe("car:2");
  expect(go(api, at(2, "bank"), -1)).toBe("bank:1");
});

it("does not stay on a document that comes again in the next group", () => {
  const api = grid(AXIS);
  expect(go(api, at(2, "bank"), 1)).toBe("car:3");
  expect(go(api, at(2, "car"), -1)).toBe("bank:1");
  expect(go(api, at(3, "car"), 1)).toBeNull();
});

it("skips collapsed groups", () => {
  expect(go(grid(AXIS, ["car"]), at(1, "bank"), 1)).toBe("bank:2");
  expect(go(grid(AXIS, ["car"]), at(2, "bank"), 1)).toBe("home:3");
});

it("goes past rows that are not wanted, headers and other rows of the document", () => {
  const but = (...ids: number[]) => (row: Row) => !ids.includes(row.id);
  const next = (api: GridApi, from: RowPosition, step: 1 | -1, wanted: (row: Row) => boolean) => {
    const data = neighbour<Row>(api, from, step, wanted)?.data;
    return data ? positionOf(data).rowId : null;
  };
  expect(next(grid(null), at(1), 1, but(2))).toBe("3");
  expect(next(grid(null), at(3), -1, but(2))).toBe("1");
  expect(next(grid(null), at(1), 1, but(2, 3))).toBeNull();
  // The header of car is a copy of 2, the next row of which is 2 again.
  expect(next(grid(AXIS), at(1, "bank"), 1, but(2))).toBe("car:3");
  expect(next(grid(AXIS), at(2, "bank"), 1, () => true)).toBe("car:3");
  // A document that is not wanted itself is still a place to start from.
  expect(next(grid(AXIS), at(2, "bank"), 1, but(2))).toBe("car:3");
});

it("finds the first wanted row from the top, among those on screen", () => {
  const first = (api: GridApi, wanted: (row: Row) => boolean) => {
    const data = firstDisplayed<Row>(api, wanted)?.data;
    return data ? positionOf(data).rowId : null;
  };
  expect(first(grid(null), () => true)).toBe("1");
  expect(first(grid(AXIS), () => true)).toBe("bank:1");
  expect(first(grid(AXIS), ({ id }) => id === 3)).toBe("car:3");
  expect(first(grid(AXIS, ["bank"]), () => true)).toBe("car:2");
  expect(first(grid(AXIS, ["bank"]), ({ id }) => id === 1)).toBeNull();
});

it("goes on from another row of the document when its own is gone", () => {
  expect(go(grid(null), at(2, "car"), 1)).toBe("3");
  expect(go(grid(AXIS, ["bank"]), at(2, "bank"), 1)).toBe("car:3");
  expect(displayedNode(grid(AXIS, ["bank"]), at(1, "bank"))).toBeNull();
  expect(go(grid(AXIS, ["bank"]), at(1, "bank"), 1)).toBeNull();
});

it("finds the same row in a new list, or else the first open one of the document", () => {
  const find = (axis: GroupAxis<Row> | null, collapsed: string[], from: RowPosition) => {
    const row = instanceOf(buildGroupedRows(ROWS, axis, new Set(collapsed)), from);
    return row && positionOf(row).rowId;
  };
  expect(find(AXIS, [], at(2, "car"))).toBe("car:2");
  expect(find(AXIS, [], at(2))).toBe("bank:2");
  expect(find(AXIS, ["bank"], at(2))).toBe("car:2");
  // Of a closed group there is only the header, a copy of its first member.
  expect(find(AXIS, ["bank"], at(1))).toBeUndefined();
  expect(find(null, [], at(2, "car"))).toBe("2");
});
