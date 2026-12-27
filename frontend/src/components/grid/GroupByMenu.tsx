import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import { useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";

export interface GroupByMenuProps {
  axes: readonly { key: string; label: string }[];
  value: string | null;
  onChange: (axis: string | null) => void;
  /** Icon only. */
  compact?: boolean;
}

export default function GroupByMenu({ axes, value, onChange, compact = false }: GroupByMenuProps) {
  const { t } = useTranslation("documents");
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
        {axes.map((axis) => option(axis.key, axis.label))}
      </Menu>
    </>
  );
}
