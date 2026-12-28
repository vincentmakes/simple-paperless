import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { visuallyHidden } from "@mui/utils";
import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PickerOption } from "@/lib/pickerOptions";
import { iconSize, layout } from "@/theme";
import { treeIndent } from "./grid/treeIndent";
import MaterialSymbol from "./MaterialSymbol";

export interface PickerOptionRowProps {
  /** What MUI passes to `renderOption`. */
  optionProps: HTMLAttributes<HTMLLIElement> & { key?: unknown };
  option: PickerOption;
  /** The visual identity of an entry: a colour dot or an icon. */
  marker: ReactNode;
  /** The list is narrowed to what was typed, so that what is above an option may be missing. */
  searching?: boolean;
}

export default function PickerOptionRow({ optionProps, option, marker, searching = false }: PickerOptionRowProps) {
  const { t } = useTranslation();
  const { key: _key, ...rest } = optionProps;
  const creating = option.kind === "create";
  const { above, level = 0 } = option.kind === "item" ? option : {};
  const seen = above && above.gone + (searching ? above.listed : "");
  return (
    <Box
      component="li"
      {...rest}
      sx={(theme) => ({
        gap: 1.25,
        [theme.breakpoints.down("sm")]: { minHeight: layout.touchTarget },
      })}
    >
      {!searching && level > 0 && <Box sx={{ width: treeIndent(level), ml: -1.25, flexShrink: 0 }} />}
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
        {seen && (
          <Box component="span" sx={{ color: "text.secondary" }}>
            {seen}
          </Box>
        )}
        {/* The place of an option says what is above it, to those who see it. */}
        {!searching && above?.listed && <span style={visuallyHidden as CSSProperties}>{above.listed}</span>}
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
