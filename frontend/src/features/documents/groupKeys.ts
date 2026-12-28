/**
 * What the groups of the document list are known by. The keys of collapsed groups are stored in
 * the browser and outlive the session, so none of them may hold a name: the next person at this
 * browser could read it. A key is an id, a date or a fixed word.
 */
import { NOT_SET_KEY } from "@/components/grid/rowGrouping";
import type { AxisKey } from "./prefs";

/** The one group of all storage paths that this user may not see. */
export const HIDDEN_PATHS_KEY = "__not_visible__";

/**
 * A folder of storage paths, by how deep it is and the smallest id in it. Folders beside each
 * other have no id in common, and the depth tells a folder from the one inside it that has the
 * same smallest id. A storage path that is added has a larger id, and changes no key.
 */
export const folderKey = (depth: number, ids: readonly number[]) => `f${depth}:${Math.min(...ids)}`;

const ID = "[1-9]\\d{0,9}";
const BY_ID = new RegExp(`^${ID}$`);

/** The keys that `useGroupAxes` makes, besides the one of the documents without a value. */
const SHAPES: Record<AxisKey, RegExp> = {
  // With a slash while the tags are nested.
  tags: new RegExp(`^/?${ID}$`),
  correspondent: BY_ID,
  document_type: BY_ID,
  storage_path: new RegExp(`^(?:${ID}|f[1-9]\\d{0,2}:${ID}|${HIDDEN_PATHS_KEY})$`),
  year: /^\d{4}$/,
  month: /^\d{4}-\d{2}$/,
};

/** Whether this can be the key of a group on this axis. Nothing with a name in it can. */
export const isGroupKey = (axis: AxisKey, key: unknown): key is string =>
  typeof key === "string" && (key === NOT_SET_KEY || SHAPES[axis].test(key));
