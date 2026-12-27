import Autocomplete from "@mui/material/Autocomplete";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCreateReference, useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import { filterPickerOptions, pickerOptionKey, type PickerOption } from "@/lib/pickerOptions";
import { iconSize } from "@/theme";
import type { ReferenceKind } from "@/types";
import MaterialSymbol, { type IconName } from "./MaterialSymbol";
import PickerOptionRow from "./PickerOptionRow";

export type EntityKind = Exclude<ReferenceKind, "tags">;

export interface EntityPickerProps {
  kind: EntityKind;
  /** `null` is "None". */
  value: number | null;
  onChange: (id: number | null) => void;
  /** Default: the name of the kind. */
  label?: string;
  /** Offer "Create …" to users who may add entries. Default true; never for storage paths. */
  allowCreate?: boolean;
  size?: "small" | "medium";
  disabled?: boolean;
  autoFocus?: boolean;
  error?: boolean;
  helperText?: string;
}

const KIND_ICON: Record<EntityKind, IconName> = {
  correspondents: "person",
  documentTypes: "description",
  storagePaths: "folder",
};

/** One correspondent, document type or storage path, or none. */
export default function EntityPicker({
  kind,
  value,
  onChange,
  label,
  allowCreate = true,
  size,
  disabled,
  autoFocus,
  error,
  helperText,
}: EntityPickerProps) {
  const { t } = useTranslation();
  const lists = useReferenceData();
  const items = lists[kind];
  const nameOf = useReferenceName();
  const { canCreate, create } = useCreateReference(kind);
  const [busy, setBusy] = useState(false);
  const text = {
    correspondents: {
      label: t("picker.correspondents.label"),
      noOptions: t("picker.correspondents.noOptions"),
    },
    documentTypes: {
      label: t("picker.documentTypes.label"),
      noOptions: t("picker.documentTypes.noOptions"),
    },
    storagePaths: {
      label: t("picker.storagePaths.label"),
      noOptions: t("picker.storagePaths.noOptions"),
    },
  }[kind];
  const noneLabel = t("picker.none");

  const options = useMemo<PickerOption[]>(
    () => [
      { kind: "none", name: noneLabel },
      ...items.map<PickerOption>((item) => ({
        kind: "item",
        id: item.id,
        name: item.name,
        count: item.document_count,
      })),
    ],
    [items, noneLabel],
  );
  // An id that is not in the list *yet* is not unknown.
  const waiting = lists.loading && value !== null && !lists.byId[kind].has(value);
  const selected: PickerOption | null =
    value === null
      ? null
      : { kind: "item", id: value, name: waiting ? t("states.loading") : (nameOf(kind, value) ?? "") };

  const handleChange = async (option: PickerOption | null) => {
    if (option?.kind !== "create") {
      onChange(option?.kind === "item" ? option.id : null);
      return;
    }
    setBusy(true);
    const item = await create(option.name);
    setBusy(false);
    if (item) onChange(item.id);
  };

  return (
    <Autocomplete<PickerOption>
      fullWidth
      autoHighlight
      size={size}
      disabled={disabled || busy}
      loading={lists.loading}
      options={options}
      value={selected}
      onChange={(_, option) => void handleChange(option)}
      getOptionLabel={(option) => option.name}
      getOptionKey={pickerOptionKey}
      isOptionEqualToValue={(a, b) => pickerOptionKey(a) === pickerOptionKey(b)}
      filterOptions={(shown, state) =>
        filterPickerOptions(shown, state, allowCreate && canCreate ? options : null)
      }
      clearText={t("picker.clear")}
      openText={t("picker.open")}
      closeText={t("actions.close")}
      noOptionsText={text.noOptions}
      loadingText={t("states.loading")}
      renderOption={(optionProps, option) => (
        <PickerOptionRow
          key={pickerOptionKey(option)}
          optionProps={optionProps}
          option={option}
          marker={
            <MaterialSymbol
              icon={option.kind === "none" ? "remove" : KIND_ICON[kind]}
              size={iconSize.sm}
              color="text.secondary"
            />
          }
        />
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label ?? text.label}
          placeholder={noneLabel}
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
