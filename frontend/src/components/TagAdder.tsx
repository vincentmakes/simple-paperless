import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import type { PopperProps } from "@mui/material/Popper";
import TextField from "@mui/material/TextField";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCreateReference, useReferenceData } from "@/hooks/useReferenceData";
import { useTagTree } from "@/hooks/useTagTree";
import { filterPickerOptions, pickerOptionKey, tagOptions, type PickerOption } from "@/lib/pickerOptions";
import TagOptionRow from "./TagOptionRow";

export interface TagAdderProps {
  /** Tags that are there already are not offered. */
  chosen: readonly number[];
  onAdd: (id: number) => void;
  /** Escape was pressed. */
  onClose: () => void;
  label: string;
}

/** The list stays in place below the field, instead of floating over the surface it is on. */
function ListInPlace({ children }: PopperProps) {
  return <div>{children as React.ReactNode}</div>;
}

/**
 * The options of `TagPicker` as a surface of their own, one tag at a time: a search field over an
 * open list. What is picked is reported at once, and the list stays for the next one.
 */
export default function TagAdder({ chosen, onAdd, onClose, label }: TagAdderProps) {
  const { t } = useTranslation();
  const { tags, loading } = useReferenceData();
  const { canCreate, create } = useCreateReference("tags");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const tree = useTagTree();
  const all = useMemo(() => tagOptions(tags, tree, chosen), [tags, tree, chosen]);
  const options = useMemo<PickerOption[]>(() => {
    const taken = new Set(chosen);
    return all.filter((option) => option.kind !== "item" || !taken.has(option.id));
  }, [all, chosen]);

  const pick = async (option: PickerOption | null) => {
    if (busy) return;
    // Here, not by `onInputChange`: that is not called when the field already says what was picked.
    if (option?.kind === "item") {
      setTyped("");
      onAdd(option.id);
    }
    if (option?.kind !== "create") return;
    setBusy(true);
    const tag = await create(option.name);
    setBusy(false);
    if (!tag) return;
    // Unless the next name is being typed already.
    setTyped((now) => (now === typed ? "" : now));
    onAdd(tag.id);
  };

  return (
    <Autocomplete<PickerOption>
      open
      fullWidth
      autoHighlight
      disableCloseOnSelect
      size="small"
      loading={loading}
      options={options}
      value={null}
      onChange={(_, option) => void pick(option)}
      onClose={(_, reason) => {
        if (reason === "escape") onClose();
      }}
      inputValue={typed}
      onInputChange={(_, text, reason) => setTyped(reason === "input" ? text : "")}
      getOptionLabel={(option) => option.name}
      getOptionKey={pickerOptionKey}
      filterOptions={(shown, state) => filterPickerOptions(shown, state, canCreate ? all : null)}
      noOptionsText={t("tags.noOptions")}
      loadingText={t("states.loading")}
      forcePopupIcon={false}
      slots={{ popper: ListInPlace }}
      slotProps={{
        paper: { elevation: 0, sx: { border: 0, borderRadius: 0, boxShadow: "none" } },
        listbox: { sx: { maxHeight: 264 } },
      }}
      renderOption={(optionProps, option, { inputValue }) => (
        <TagOptionRow
          key={pickerOptionKey(option)}
          optionProps={optionProps}
          option={option}
          searching={inputValue.trim() !== ""}
        />
      )}
      renderInput={(params) => (
        <Box sx={{ p: 1, borderBottom: 1, borderColor: "divider" }}>
          <TextField
            {...params}
            autoFocus
            placeholder={label}
            slotProps={{
              htmlInput: { ...params.inputProps, "aria-label": label },
              input: {
                ...params.InputProps,
                endAdornment: busy && <CircularProgress size={18} />,
              },
            }}
          />
        </Box>
      )}
    />
  );
}
