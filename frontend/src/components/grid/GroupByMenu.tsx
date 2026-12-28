import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Switch from "@mui/material/Switch";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useId, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";

/** A choice that belongs to one axis: whether its groups are nested. */
export interface AxisNesting {
  axis: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export interface GroupByMenuProps {
  axes: readonly { key: string; label: string }[];
  value: string | null;
  onChange: (axis: string | null) => void;
  /** Each is a switch under the axis it is for. */
  nestings?: readonly AxisNesting[];
  /** Icon only. */
  compact?: boolean;
}

export default function GroupByMenu({ axes, value, onChange, nestings = [], compact = false }: GroupByMenuProps) {
  const { t } = useTranslation("documents");
  const hintId = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const active = axes.find((axis) => axis.key === value);
  const label = active ? t("grid.groupedBy", { axis: active.label }) : t("grid.groupBy");
  const icon = <MaterialSymbol icon="workspaces" size={compact ? iconSize.md : iconSize.sm} />;
  const trigger = {
    "aria-label": label,
    "aria-haspopup": "menu",
    "aria-expanded": anchor !== null,
    onClick: (event: MouseEvent<HTMLElement>) => setAnchor(event.currentTarget),
  } as const;

  const choose = (key: string | null) => {
    setAnchor(null);
    onChange(key);
  };
  const option = (key: string | null, text: string) => (
    <MenuItem
      key={key ?? "none"}
      role="menuitemradio"
      aria-checked={(active?.key ?? null) === key}
      selected={(active?.key ?? null) === key}
      onClick={() => choose(key)}
    >
      <ListItemIcon>
        {(active?.key ?? null) === key && (
          <MaterialSymbol icon="check" size={iconSize.sm} color="primary.main" />
        )}
      </ListItemIcon>
      {text}
    </MenuItem>
  );

  // The menu stays open: the effect shows in the list behind it.
  const nestingItem = (nesting: AxisNesting) => (
    <MenuItem
      key={`${nesting.axis} nesting`}
      role="menuitemcheckbox"
      aria-label={nesting.label}
      aria-describedby={`${hintId}-${nesting.axis}`}
      aria-checked={nesting.checked}
      onClick={() => nesting.onChange(!nesting.checked)}
      sx={{ alignItems: "flex-start", gap: 2, whiteSpace: "normal", maxWidth: 340 }}
    >
      <ListItemIcon />
      <Box sx={{ flex: 1, minWidth: 0, ml: -2 }}>
        {nesting.label}
        <Typography id={`${hintId}-${nesting.axis}`} variant="caption" component="p" color="text.secondary">
          {nesting.hint}
        </Typography>
      </Box>
      <Switch
        size="small"
        checked={nesting.checked}
        slotProps={{ input: { "aria-hidden": true, tabIndex: -1 } }}
        sx={{ pointerEvents: "none" }}
      />
    </MenuItem>
  );

  return (
    <>
      {compact ? (
        <Tooltip title={label}>
          <IconButton {...trigger} color={active ? "primary" : "default"}>
            {icon}
          </IconButton>
        </Tooltip>
      ) : (
        <Button
          {...trigger}
          color={active ? "primary" : "inherit"}
          startIcon={icon}
          endIcon={<MaterialSymbol icon="arrow_drop_down" size={iconSize.sm} />}
        >
          {label}
        </Button>
      )}
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { sx: { minWidth: 200 } } }}
      >
        {option(null, t("grid.noGrouping"))}
        <Divider />
        {/* An array: the menu's own keyboard handling does not look inside a fragment. */}
        {axes.flatMap((axis) => [
          option(axis.key, axis.label),
          ...nestings.filter((nesting) => nesting.axis === axis.key).map(nestingItem),
        ])}
      </Menu>
    </>
  );
}
