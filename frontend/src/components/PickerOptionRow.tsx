import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { HTMLAttributes, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PickerOption } from "@/lib/pickerOptions";
import { iconSize, layout } from "@/theme";
import MaterialSymbol from "./MaterialSymbol";

export interface PickerOptionRowProps {
  /** What MUI passes to `renderOption`. */
  optionProps: HTMLAttributes<HTMLLIElement> & { key?: unknown };
  option: PickerOption;
  /** The visual identity of an entry: a colour dot or an icon. */
  marker: ReactNode;
}

export default function PickerOptionRow({ optionProps, option, marker }: PickerOptionRowProps) {
  const { t } = useTranslation();
  const { key: _key, ...rest } = optionProps;
  const creating = option.kind === "create";
  return (
    <Box
      component="li"
      {...rest}
      sx={(theme) => ({
        gap: 1.25,
        [theme.breakpoints.down("sm")]: { minHeight: layout.touchTarget },
      })}
    >
      {creating ? <MaterialSymbol icon="add" size={iconSize.sm} color="primary.main" /> : marker}
      <Typography
        variant="body2"
        noWrap
        sx={{
          flex: 1,
          minWidth: 0,
          ...(creating && { color: "primary.main", fontWeight: 600 }),
          ...(option.kind === "none" && { color: "text.secondary" }),
        }}
      >
        {creating ? t("picker.create", { name: option.name }) : option.name}
      </Typography>
      {option.kind === "item" && option.count !== undefined && (
        <Typography
          variant="caption"
          color="text.secondary"
          aria-label={t("picker.documentCount", { count: option.count })}
        >
          {option.count}
        </Typography>
      )}
    </Box>
  );
}
