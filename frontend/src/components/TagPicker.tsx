import Autocomplete from "@mui/material/Autocomplete";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCreateReference, useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import { useTagTree } from "@/hooks/useTagTree";
import { filterPickerOptions, pickerOptionKey, tagOption, tagOptions, type PickerOption } from "@/lib/pickerOptions";
import { listNames } from "@/lib/listNames";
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
  /**
   * What the tags are for, which decides what comes with one that is picked: with tags for a
   * document those above it, with tags to take away those below it. Default: `add`.
   */
  purpose?: "add" | "remove";
}

/** What came along with the last change, by itself. */
interface Along {
  what: "added" | "removed" | "kept";
  ids: readonly number[];
}

/**
 * Several tags. An id that is not in the list is kept, never dropped. The value is always what
 * Paperless-ngx would make of it: tags come and go with those above or below them.
 */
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
  purpose = "add",
}: TagPickerProps) {
  const { t, i18n } = useTranslation();
  const { tags, byId, loading } = useReferenceData();
  const nameOf = useReferenceName();
  const { canCreate, create } = useCreateReference("tags");
  const [busy, setBusy] = useState(false);
  const tree = useTagTree();
  const [along, setAlong] = useState<Along | null>(null);

  // Creating a tag takes a moment, in which the selection may change.
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  const options = useMemo<PickerOption[]>(() => tagOptions(tags, tree, value), [tags, tree, value]);
  const selected = tree.sort(value).map<PickerOption>((id) => {
    const tag = byId.tags.get(id);
    return tag ? tagOption(tag) : { kind: "item", id, name: nameOf("tags", id) ?? "", color: "" };
  });

  const handleChange = async (next: PickerOption[]) => {
    const ids = next.flatMap((o) => (o.kind === "item" ? [o.id] : []));
    const toCreate = next.find((o) => o.kind === "create");
    if (!toCreate) {
      const add = ids.filter((id) => !value.includes(id));
      const remove = value.filter((id) => !ids.includes(id));
      const changed =
        purpose === "add"
          ? tree.change(value, { add, remove })
          : [...new Set([...value.filter((id) => !tree.withAbove(remove).includes(id)), ...tree.withBelow(add)])];
      const more = changed.filter((id) => !ids.includes(id));
      const fewer = ids.filter((id) => !changed.includes(id));
      setAlong(
        more.length > 0
          ? { what: purpose === "add" ? "added" : "removed", ids: more }
          : fewer.length > 0
            ? { what: purpose === "add" ? "removed" : "kept", ids: fewer }
            : null,
      );
      onChange(changed);
      return;
    }
    setAlong(null);
    setBusy(true);
    const tag = await create(toCreate.name);
    setBusy(false);
    if (tag) latest.current.onChange([...latest.current.value, tag.id]);
  };

  const names = along && listNames(tree.sort(along.ids).map((id) => nameOf("tags", id) ?? ""), i18n.resolvedLanguage);
  const count = along?.ids.length;
  const alongText =
    along &&
    {
      added: t("tags.alsoAdded", { count, names }),
      removed: t("tags.alsoRemoved", { count, names }),
      kept: t("tags.alsoKept", { count, names }),
    }[along.what];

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
      renderOption={(optionProps, option, { inputValue }) => (
        <TagOptionRow
          key={pickerOptionKey(option)}
          optionProps={optionProps}
          option={option}
          searching={inputValue.trim() !== ""}
        />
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
          helperText={helperText ?? alongText}
          autoFocus={autoFocus}
          slotProps={{
            formHelperText: { "aria-live": "polite" },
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
