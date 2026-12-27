import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import type { SxProps, Theme } from "@mui/material/styles";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import CheckboxIcon from "@/components/grid/CheckboxIcon";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { useIsPhone } from "@/hooks/useViewport";
import { iconSize, layout } from "@/theme";
import ColorDot from "../ColorDot";

export interface OptionRowProps {
  label: string;
  /** For screen readers, where the label alone does not say which one it is. */
  name?: string;
  checked: boolean;
  /** Some of what this stands for is ticked. */
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  count?: number;
  color?: string;
  icon?: IconName;
  muted?: boolean;
  sx?: SxProps<Theme>;
}

/** One checkbox of a filter section, with what it stands for and its document count. */
export default function OptionRow({
  label,
  name = label,
  checked,
  indeterminate = false,
  onChange,
  count,
  color,
  icon,
  muted = false,
  sx,
}: OptionRowProps) {
  const { t } = useTranslation();
  const boxSize = useIsPhone() ? 20 : 16;
  return (
    <Box
      component="label"
      sx={[
        {
          display: "flex",
          alignItems: "center",
          gap: 1,
          mx: -1,
          px: 1,
          minHeight: { xs: layout.touchTarget, sm: 32 },
          borderRadius: 1,
          cursor: "pointer",
          "&:hover": { bgcolor: "action.hover" },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Checkbox
        size="small"
        checked={checked}
        indeterminate={indeterminate}
        onChange={(event) => onChange(event.target.checked)}
        slotProps={{
          input: {
            "aria-label":
              count === undefined
                ? name
                : `${name}, ${t("picker.documentCount", { count })}`,
          },
        }}
        icon={<CheckboxIcon size={boxSize} />}
        checkedIcon={<CheckboxIcon size={boxSize} icon="check" />}
        indeterminateIcon={<CheckboxIcon size={boxSize} icon="remove" />}
        sx={{ p: 0.25, ml: -0.25 }}
      />
      {color !== undefined && <ColorDot color={color} />}
      {icon && <MaterialSymbol icon={icon} size={iconSize.xs} color="text.secondary" />}
      <Typography
        component="span"
        noWrap
        title={name}
        sx={{
          flex: 1,
          minWidth: 0,
          fontSize: { xs: 15, sm: 13.5 },
          fontWeight: checked ? 600 : 400,
          ...(muted && { fontStyle: "italic", color: "text.secondary" }),
        }}
      >
        {label}
      </Typography>
      {count !== undefined && (
        <Typography
          component="span"
          sx={{ fontSize: 12, color: "text.secondary", fontVariantNumeric: "tabular-nums" }}
        >
          {count}
        </Typography>
      )}
    </Box>
  );
}
