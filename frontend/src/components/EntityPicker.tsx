import Autocomplete from "@mui/material/Autocomplete";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import { useMemo, useState, type ReactNode } from "react";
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
  helperText?: ReactNode;
  /**
   * Emptying the field by hand means "None" at once. Default true. `false` where each change
   * is saved as it is made: there it is most likely the start of typing another name, and
   * "None" is picked from the list or with the clear button.
   */
  emptyIsNone?: boolean;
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
  emptyIsNone = true,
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
  const selected: PickerOption | null =
    value === null
      ? null
      : { kind: "item", id: value, name: nameOf(kind, value) ?? "" };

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
      onChange={(event, option, reason) => {
        if (!emptyIsNone && reason === "clear" && event.type === "change") return;
        void handleChange(option);
      }}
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
