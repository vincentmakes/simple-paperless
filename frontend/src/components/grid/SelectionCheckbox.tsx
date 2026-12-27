import Checkbox from "@mui/material/Checkbox";
import CheckboxIcon from "./CheckboxIcon";
import { checkState, useSelectedIds, type SelectionStore } from "./selection";

interface Props {
  store: SelectionStore;
  ids: readonly number[];
  label: string;
  /** Leave it to the pointer: another control does the same for everyone else. */
  pointerOnly?: boolean;
}

/** Selects or clears a set of rows; half ticked while only some are selected. */
export default function SelectionCheckbox({ store, ids, label, pointerOnly = false }: Props) {
  const state = checkState(ids, useSelectedIds(store));
  return (
    <Checkbox
      size="small"
      disabled={ids.length === 0}
      checked={state === "all"}
      indeterminate={state === "some"}
      icon={<CheckboxIcon />}
      checkedIcon={<CheckboxIcon icon="check" />}
      indeterminateIcon={<CheckboxIcon icon="remove" />}
      onClick={(event) => event.stopPropagation()}
      onChange={() => store.toggle(ids, state !== "all")}
      slotProps={{ input: { "aria-label": label, tabIndex: pointerOnly ? -1 : undefined } }}
      // A larger target than the box, without taking more room.
      sx={{ p: { xs: "14px", sm: 1 }, m: { xs: "-14px", sm: -1 }, "&.Mui-disabled": { opacity: 0.4 } }}
    />
  );
}
