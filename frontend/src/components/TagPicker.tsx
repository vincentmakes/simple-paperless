import Autocomplete from "@mui/material/Autocomplete";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCreateReference, useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import { filterPickerOptions, pickerOptionKey, tagOption, type PickerOption } from "@/lib/pickerOptions";
import TagChip from "./TagChip";
import TagOptionRow from "./TagOptionRow";

export interface TagPickerProps {
  value: number[];
  onChange: (ids: number[]) => void;
  /** Default: "Tags". */
  label?: string;
  /** Offer "Create …" to users who may add tags. Default true. */
  allowCreate?: boolean;
  size?: "small" | "medium";
  disabled?: boolean;
  autoFocus?: boolean;
  error?: boolean;
  helperText?: string;
}

/** Several tags. An id that is not in the list is kept, never dropped. */
export default function TagPicker({
  value,
  onChange,
  label,
  allowCreate = true,
  size,
  disabled,
  autoFocus,
  error,
  helperText,
}: TagPickerProps) {
  const { t } = useTranslation();
  const { tags, byId, loading } = useReferenceData();
  const nameOf = useReferenceName();
  const { canCreate, create } = useCreateReference("tags");
  const [busy, setBusy] = useState(false);

  // Creating a tag takes a moment, in which the selection may change.
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  const options = useMemo<PickerOption[]>(() => tags.map(tagOption), [tags]);
  const selected = value.map<PickerOption>((id) => {
    const tag = byId.tags.get(id);
    return tag ? tagOption(tag) : { kind: "item", id, name: nameOf("tags", id) ?? "", color: "" };
  });

  const handleChange = async (next: PickerOption[]) => {
    const ids = next.flatMap((o) => (o.kind === "item" ? [o.id] : []));
    const toCreate = next.find((o) => o.kind === "create");
    if (!toCreate) {
      onChange(ids);
      return;
    }
    setBusy(true);
    const tag = await create(toCreate.name);
    setBusy(false);
    if (tag) latest.current.onChange([...latest.current.value, tag.id]);
  };

  return (
    <Autocomplete<PickerOption, true>
      multiple
      fullWidth
      disableCloseOnSelect
      filterSelectedOptions
      autoHighlight
      size={size}
      disabled={disabled || busy}
      loading={loading}
      options={options}
      value={selected}
      onChange={(_, next) => void handleChange(next)}
      getOptionLabel={(option) => option.name}
      getOptionKey={pickerOptionKey}
      isOptionEqualToValue={(a, b) => pickerOptionKey(a) === pickerOptionKey(b)}
      filterOptions={(shown, state) =>
        filterPickerOptions(shown, state, allowCreate && canCreate ? options : null)
      }
      clearText={t("picker.clear")}
      openText={t("picker.open")}
      closeText={t("actions.close")}
      noOptionsText={t("tags.noOptions")}
      loadingText={t("states.loading")}
      renderOption={(optionProps, option) => (
        <TagOptionRow key={pickerOptionKey(option)} optionProps={optionProps} option={option} />
      )}
      renderTags={(chosen, getTagProps) =>
        chosen.map((option, index) => {
          const { key: _key, ...tagProps } = getTagProps({ index });
          return (
            <TagChip
              key={pickerOptionKey(option)}
              {...tagProps}
              tag={{ name: option.name, color: (option.kind === "item" && option.color) || "" }}
              size="small"
            />
          );
        })
      }
      renderInput={(params) => (
        <TextField
          {...params}
          label={label ?? t("tags.label")}
          placeholder={value.length === 0 ? t("tags.placeholder") : undefined}
          error={error}
          helperText={helperText}
          autoFocus={autoFocus}
          slotProps={{
            input: {
              ...params.InputProps,
              endAdornment: (
                <>
                  {busy && <CircularProgress size={18} />}
                  {params.InputProps.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  );
}
