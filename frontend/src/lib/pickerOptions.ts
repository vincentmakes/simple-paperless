import { createFilterOptions, type FilterOptionsState } from "@mui/material/useAutocomplete";
import type { Tag } from "@/types";
import type { TagTree } from "./tagTree";
import { PATH_SEPARATOR } from "./tree";

/** A row in a tag / correspondent / document type picker. */
export type PickerOption =
  | {
      kind: "item";
      id: number;
      name: string;
      color?: string;
      count?: number;
      /** Only in a tree: the names above it that are not in the list with it, and those that are. */
      above?: { gone: string; listed: string };
      /** Only in a tree: how many levels it is moved in below what is listed. */
      level?: number;
    }
  | { kind: "none"; name: string }
  | { kind: "create"; name: string };

export const tagOption = (tag: Tag): Extract<PickerOption, { kind: "item" }> => ({
  kind: "item",
  id: tag.id,
  name: tag.name,
  color: tag.color,
  count: tag.document_count,
});

const path = (names: readonly string[]) => names.map((name) => name + PATH_SEPARATOR).join("");

/**
 * All tags, as their pickers list them: as they come, or each below its parent. The ones that
 * are `chosen` are not in the list on screen. What is below one of them would look as if it were
 * inside whatever stands before it, so that it is moved out and says where it belongs.
 */
export function tagOptions(tags: readonly Tag[], tree: TagTree, chosen: readonly number[] = []): PickerOption[] {
  if (!tree.nested) return tags.map(tagOption);
  const taken = new Set(chosen);
  return tree.nodes.map(({ tag }) => {
    const above = tree.above(tag.id);
    const gone = above.reduce((end, id, i) => (taken.has(id) ? i + 1 : end), 0);
    const names = above.map((id) => tree.node(id)!.label);
    return {
      ...tagOption(tag),
      above: { gone: path(names.slice(0, gone)), listed: path(names.slice(gone)) },
      level: above.length - gone,
    };
  });
}

export function pickerOptionKey(option: PickerOption): string {
  return option.kind === "item" ? `item-${option.id}` : option.kind;
}

const matchByName = createFilterOptions<PickerOption>({ stringify: (option) => option.name });

const normalize = (name: string) => name.trim().toLocaleLowerCase();

/**
 * Options matching what was typed, with a "Create" row last when creating is
 * allowed and no entry has that exact name already.
 * `known` is every entry there is, or `null` when creating is not allowed:
 * `options` can lack some, as the picker leaves out the ones chosen already.
 */
export function filterPickerOptions(
  options: PickerOption[],
  state: FilterOptionsState<PickerOption>,
  known: PickerOption[] | null,
): PickerOption[] {
  const typed = state.inputValue.trim();
  const matches = matchByName(
    typed ? options.filter((o) => o.kind !== "none") : options,
    { ...state, inputValue: typed },
  );
  if (!typed || !known) return matches;
  const exists = known.some((o) => o.kind === "item" && normalize(o.name) === normalize(typed));
  return !exists ? [...matches, { kind: "create", name: typed }] : matches;
}
