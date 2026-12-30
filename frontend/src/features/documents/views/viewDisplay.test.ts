import { COLUMN_IDS, DEFAULT_PREFS } from "../prefs";
import { displayOf, fromServer, keepExisting, toServer, validateDisplays, withoutEntry } from "./viewDisplay";

const DISPLAY = displayOf({ ...DEFAULT_PREFS, groupBy: "tags", storagePathFolders: false });
const validate = (byView: unknown) => validateDisplays({ byView }).byView;

it("holds the display of the list and nothing else of its preferences", () => {
  expect(Object.keys(DISPLAY).sort()).toEqual(["columnOrder", "groupBy", "hiddenColumns", "nestedTags", "storagePathFolders"]);
});

it("accepts what it wrote itself", () => {
  const byView = { 3: DISPLAY, 12: { ...DISPLAY, groupBy: null } };
  expect(validate(JSON.parse(JSON.stringify(byView)))).toEqual(byView);
});

it.each([["nothing", undefined], ["a list", [DISPLAY]], ["a text", "x"]])("has no entries from %s", (_, raw) => {
  expect(validate(raw)).toBeUndefined();
});

it("drops ids and entries that are none", () => {
  expect(validate({ 0: DISPLAY, "-1": DISPLAY, "3x": DISPLAY, 4: "tags", 5: null, 6: {}, 7: [DISPLAY] })).toEqual({});
});

it("leaves out the parts it does not know, so that they stay as they are", () => {
  expect(validate({ 3: { groupBy: "owner", storagePathFolders: "yes", hiddenColumns: ["added", "nope", "title"] } })).toEqual({
    3: { hiddenColumns: ["added"] },
  });
});

it("does not bring back whether storage paths were folders from before that was the default", () => {
  expect(validate({ 3: { groupBy: "storage_path", nestStoragePaths: false }, 4: { nestStoragePaths: false } })).toEqual({
    3: { groupBy: "storage_path" },
  });
  expect(validate({ 3: { storagePathFolders: false } })).toEqual({ 3: { storagePathFolders: false } });
});

it("gives an old order the columns that came later", () => {
  const entry = validate({ 3: { columnOrder: ["created", "title"], hiddenColumns: [] } })![3];
  expect([...entry.columnOrder!].sort()).toEqual([...COLUMN_IDS].sort());
  expect(entry.hiddenColumns).toEqual(DEFAULT_PREFS.hiddenColumns);
});

it("forgets views that are gone", () => {
  const displays = { byView: { 3: DISPLAY, 4: DISPLAY } };
  expect(keepExisting(displays, [4, 9])).toEqual({ byView: { 4: DISPLAY } });
  expect(keepExisting(displays, [3, 4])).toBe(displays);
});

it("keeps a view that was saved after the ids were looked up", () => {
  const seen = { byView: { 3: DISPLAY, 4: DISPLAY } };
  const now = { byView: { ...seen.byView, 9: DISPLAY } };
  expect(keepExisting(now, [4], seen)).toEqual({ byView: { 4: DISPLAY, 9: DISPLAY } });
});

it("remembers whether tags were nested, and leaves it as it is for a view from before that", () => {
  expect(validate({ 3: { nestedTags: false }, 4: { groupBy: "tags" }, 5: { nestedTags: "no", groupBy: "tags" } })).toEqual({
    3: { nestedTags: false },
    4: { groupBy: "tags" },
    5: { groupBy: "tags" },
  });
});

it("comes back from the server as it was sent", () => {
  expect(toServer(DISPLAY)).toEqual({
    group_by: "tags",
    storage_path_folders: false,
    nested_tags: true,
    column_order: [...COLUMN_IDS],
    hidden_columns: DEFAULT_PREFS.hiddenColumns,
  });
  for (const display of [DISPLAY, { ...DISPLAY, groupBy: null, hiddenColumns: [] }]) {
    expect(fromServer(JSON.parse(JSON.stringify(toServer(display))))).toEqual(display);
  }
});

it("cuts what comes from the server down to what it knows, like what was stored here", () => {
  expect(fromServer({ group_by: "owner", nested_tags: false, hidden_columns: ["added", "owner", "title"] })).toEqual({
    nestedTags: false,
    hiddenColumns: ["added"],
  });
  // Saved by an older version: the columns that came later have their place, and are hidden if they usually are.
  const older = fromServer({ column_order: ["created", "title"], hidden_columns: [] })!;
  expect([...older.columnOrder!].sort()).toEqual([...COLUMN_IDS].sort());
  expect(older.hiddenColumns).toEqual(DEFAULT_PREFS.hiddenColumns);
});

it.each([undefined, {}, { group_by: "owner" }])("has no look in %j", (sent) => {
  expect(fromServer(sent)).toBeUndefined();
});

it("takes out one view", () => {
  expect(withoutEntry({ byView: { 3: DISPLAY, 33: DISPLAY } }, 3)).toEqual({ byView: { 33: DISPLAY } });
});
