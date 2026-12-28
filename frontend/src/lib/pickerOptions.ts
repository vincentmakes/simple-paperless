import { createFilterOptions, type FilterOptionsState } from "@mui/material/useAutocomplete";
import type { Tag } from "@/types";

/** A row in a tag / correspondent / document type picker. */
export type PickerOption =
  | { kind: "item"; id: number; name: string; color?: string; count?: number }
  | { kind: "none"; name: string }
  | { kind: "create"; name: string };

export const tagOption = (tag: Tag): Extract<PickerOption, { kind: "item" }> => ({
  kind: "item",
  id: tag.id,
  name: tag.name,
  color: tag.color,
  count: tag.document_count,
});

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
