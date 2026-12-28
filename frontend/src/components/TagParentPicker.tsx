import Autocomplete from "@mui/material/Autocomplete";
import TextField from "@mui/material/TextField";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import { useTagTree } from "@/hooks/useTagTree";
import { filterPickerOptions, pickerOptionKey, tagOptions, type PickerOption } from "@/lib/pickerOptions";
import TagOptionRow from "./TagOptionRow";

export interface TagParentPickerProps {
  /** The tag that gets the parent, or `null` for one that does not exist yet. */
  tagId: number | null;
  /** `null` is none. It can be a tag that this user may not see. */
  value: number | null;
  onChange: (id: number | null) => void;
  disabled?: boolean;
  error?: boolean;
  helperText?: string;
}

/** The tag to put another tag into. Offers only those that Paperless-ngx would accept. */
export default function TagParentPicker({
  tagId,
  value,
  onChange,
  disabled,
  error,
  helperText,
}: TagParentPickerProps) {
  const { t } = useTranslation();
  const { tags, loading } = useReferenceData();
  const nameOf = useReferenceName();
  const tree = useTagTree();
  const noneLabel = t("picker.none");
  const options = useMemo<PickerOption[]>(() => {
    const allowed = new Set(tree.parentsFor(tagId).map(({ tag }) => tag.id));
    return [
      { kind: "none", name: noneLabel },
      ...tagOptions(tags, tree).filter((option) => option.kind === "item" && allowed.has(option.id)),
    ];
  }, [tags, tree, tagId, noneLabel]);

  return (
    <Autocomplete<PickerOption>
      fullWidth
      autoHighlight
      disabled={disabled}
      loading={loading}
      options={options}
      value={value === null ? null : { kind: "item", id: value, name: nameOf("tags", value) ?? "" }}
      onChange={(_, option) => onChange(option?.kind === "item" ? option.id : null)}
      getOptionLabel={(option) => option.name}
      getOptionKey={pickerOptionKey}
      isOptionEqualToValue={(a, b) => pickerOptionKey(a) === pickerOptionKey(b)}
      filterOptions={(shown, state) => filterPickerOptions(shown, state, null)}
      clearText={t("picker.clear")}
      openText={t("picker.open")}
      closeText={t("actions.close")}
      noOptionsText={t("tags.noOptions")}
      loadingText={t("states.loading")}
      renderOption={(optionProps, option, { inputValue }) => (
        <TagOptionRow
          key={pickerOptionKey(option)}
          optionProps={optionProps}
          option={option}
          // The name of the chosen one stands in the field; the list is whole then.
          searching={inputValue.trim() !== "" && (value === null || inputValue !== nameOf("tags", value))}
        />
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          label={t("tags.parent")}
          placeholder={noneLabel}
          error={error}
          helperText={helperText}
          slotProps={{ formHelperText: { "aria-live": "polite" } }}
        />
      )}
    />
  );
}
