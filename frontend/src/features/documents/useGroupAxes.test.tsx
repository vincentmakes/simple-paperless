import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { allGroupKeys, NOT_SET_KEY } from "@/components/grid/rowGrouping";
import { makeStoragePath, NESTED_TAGS } from "@/test/fixtures";
import { makeReferenceData, Providers } from "@/test/render";
import type { DocumentRow, StoragePath } from "@/types";
import { HIDDEN_PATHS_KEY, isGroupKey } from "./groupKeys";
import { AXIS_KEYS, type AxisKey } from "./prefs";
import { makeRow, REFERENCE } from "./testRows";
import { useGroupAxes, type Nesting } from "./useGroupAxes";

const NESTED: Nesting = { storagePathFolders: true, nestedTags: true };
const FLAT: Nesting = { storagePathFolders: false, nestedTags: false };

function axesOf(rows: DocumentRow[], nesting: Nesting, storagePaths = REFERENCE.storagePaths) {
  const referenceData = makeReferenceData({ ...REFERENCE, tags: NESTED_TAGS, storagePaths });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Providers referenceData={referenceData}>{children}</Providers>
  );
  return renderHook(() => useGroupAxes(rows, nesting), { wrapper }).result.current;
}
/** The keys of the folders by their full names, for documents in each of the storage paths. */
function folders(paths: StoragePath[]) {
  const rows = paths.map(({ id }) => makeRow(id, { storage_path: id }));
  const { vocab } = axesOf(rows, NESTED, paths).find(({ key }) => key === "storage_path")!;
  const names = new Map<string | undefined, string>();
  for (const { key, label, parent } of vocab) {
    names.set(key, parent ? `${names.get(parent)}/${label}` : label);
  }
  expect(names.size).toBe(vocab.length);
  return Object.fromEntries([...names].map(([key, name]) => [name, key]));
}

describe("the keys of folders", () => {
  const paths = [
    makeStoragePath(12, "Medical/Dr. Meier/Bills"),
    makeStoragePath(15, "Medical/Hospital"),
    makeStoragePath(20, "Home"),
  ];

  it("hold no name, and are unique where a folder shares its smallest id with the one inside", () => {
    expect(folders(paths)).toEqual({
      Medical: "f1:12",
      "Medical/Dr. Meier": "f2:12",
      "Medical/Dr. Meier/Bills": "f3:12",
      "Medical/Hospital": "f2:15",
      Home: "f1:20",
    });
  });

  it("stay as they are when storage paths are added", () => {
    const added = [
      makeStoragePath(31, "Archive"),
      makeStoragePath(32, "Medical"),
      makeStoragePath(33, "Medical/Dr. Meier/Letters"),
      makeStoragePath(34, "Home/Garden"),
    ];
    expect(folders([...added, ...paths])).toMatchObject(folders(paths));
  });
});

// What is not accepted from the store would be open again after every reload.
it.each([["nested", NESTED], ["flat", FLAT]] as const)("has only keys that can be stored when %s", (_, nesting) => {
  const rows = [
    makeRow(1, { tags: [2, 20], correspondent: 4, document_type: 6, storage_path: 14 }),
    makeRow(2, { tags: [77], correspondent: 88, document_type: 99, storage_path: 98 }),
    makeRow(3, { created: "0999-12-31" }),
  ];
  const axes = axesOf(rows, nesting);
  expect(axes.map(({ key }) => key)).toEqual(AXIS_KEYS);
  const keys = Object.fromEntries(axes.map((axis) => [axis.key, allGroupKeys(rows, axis)])) as Record<AxisKey, string[]>;
  for (const axis of AXIS_KEYS) {
    expect(keys[axis].length).toBeGreaterThan(1);
    expect(keys[axis].filter((key) => !isGroupKey(axis, key))).toEqual([]);
  }
  expect(keys.storage_path).toEqual(expect.arrayContaining([HIDDEN_PATHS_KEY, NOT_SET_KEY]));
});
