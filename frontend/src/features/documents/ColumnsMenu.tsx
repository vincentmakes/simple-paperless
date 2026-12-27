import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import { useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import CheckboxIcon from "@/components/grid/CheckboxIcon";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useAuth } from "@/hooks/useAuth";
import { iconSize } from "@/theme";
import type { ColumnId } from "./prefs";
import { useColumnLabels } from "./useColumnText";

export interface ColumnsMenuProps {
  order: readonly ColumnId[];
  hidden: readonly ColumnId[];
  onHiddenChange: (hidden: ColumnId[]) => void;
  /** Back to the default order, widths and columns; `null` when nothing was changed. */
  onReset: (() => void) | null;
  compact?: boolean;
}

export default function ColumnsMenu({ order, hidden, onHiddenChange, onReset, compact }: ColumnsMenuProps) {
  const { t } = useTranslation("documents");
  const { can } = useAuth();
  const labels = useColumnLabels();
  const offered = order.filter((id) => id !== "storage_path" || can("view_storagepath"));
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const label = t("columnsMenu.open");
  const trigger = {
    "aria-label": label,
    "aria-haspopup": "menu",
    "aria-expanded": anchor !== null,
    onClick: (event: MouseEvent<HTMLElement>) => setAnchor(event.currentTarget),
  } as const;
  const toggle = (id: ColumnId) =>
    onHiddenChange(hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id]);

  return (
    <>
      {compact ? (
        <Tooltip title={label}>
          <IconButton {...trigger}>
            <MaterialSymbol icon="view_column" size={iconSize.md} />
          </IconButton>
        </Tooltip>
      ) : (
        <Button
          {...trigger}
          color="inherit"
          startIcon={<MaterialSymbol icon="view_column" size={iconSize.sm} />}
        >
          {label}
        </Button>
      )}
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { sx: { minWidth: 220 } } }}
      >
        {offered.map((id) => {
          const shown = !hidden.includes(id);
          return (
            <MenuItem
              key={id}
              dense
              role="menuitemcheckbox"
              aria-checked={shown}
              // The title is what a row is known by.
              disabled={id === "title"}
              onClick={() => toggle(id)}
            >
              <ListItemIcon>
                <Checkbox
                  size="small"
                  checked={shown}
                  disableRipple
                  slotProps={{ input: { "aria-hidden": true, tabIndex: -1 } }}
                  icon={<CheckboxIcon />}
                  checkedIcon={<CheckboxIcon icon="check" />}
                  sx={{ p: 0, pointerEvents: "none" }}
                />
              </ListItemIcon>
              {labels[id]}
            </MenuItem>
          );
        })}
        <Divider />
        <MenuItem dense disabled={!onReset} onClick={() => onReset?.()}>
          <ListItemIcon>
            <MaterialSymbol icon="undo" size={iconSize.sm} />
          </ListItemIcon>
          {t("columnsMenu.reset")}
        </MenuItem>
      </Menu>
    </>
  );
}
