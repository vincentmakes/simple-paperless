import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import { useContext } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { inkOn } from "@/lib/color";
import { iconSize, radius } from "@/theme";
import { GroupHeaderContext } from "./groupHeaderContext";
import type { GroupedRow, GroupInfo } from "./rowGrouping";
import SelectionCheckbox from "./SelectionCheckbox";

/** Width of the checkbox column, so the group's box lines up with the rows'. */
export const CHECKBOX_COLUMN_WIDTH = 44;

interface GroupHeaderProps {
  info: GroupInfo;
  /** The pinned copy of a header, for the pointer only: the row itself serves everyone else. */
  pinned?: boolean;
}

/** One group's heading: select all, expand / collapse, the label as a pill, the count. */
export default function GroupHeader({ info, pinned = false }: GroupHeaderProps) {
  const { t } = useTranslation("documents");
  const { toggleGroup, selection } = useContext(GroupHeaderContext);
  const { key, label, color, collapsed, count, selectableIds } = info;
  return (
    <Box
      aria-hidden={pinned || undefined}
      onClick={() => toggleGroup(key)}
      sx={{
        display: "flex",
        alignItems: "center",
        height: "100%",
        pl: selection ? 0 : 0.5,
        pr: 1.5,
        bgcolor: "background.default",
        borderBottom: 1,
        borderColor: "divider",
        cursor: "pointer",
        userSelect: "none",
        "&:hover [data-chevron]": { color: "text.primary" },
      }}
    >
      {selection && (
        <Box sx={{ width: CHECKBOX_COLUMN_WIDTH, flexShrink: 0, pl: "12px", display: "flex" }}>
          <SelectionCheckbox
            store={selection}
            ids={selectableIds}
            label={t("grid.selectGroup", { group: label })}
            pointerOnly={pinned}
          />
        </Box>
      )}
      <IconButton
        size="small"
        data-chevron
        tabIndex={pinned ? -1 : undefined}
        aria-expanded={!collapsed}
        aria-label={
          collapsed ? t("grid.expandGroup", { group: label }) : t("grid.collapseGroup", { group: label })
        }
        onClick={(event) => {
          event.stopPropagation();
          toggleGroup(key);
        }}
        sx={{ flexShrink: 0, mr: 0.5, color: "text.secondary" }}
      >
        <MaterialSymbol
          icon="keyboard_arrow_down"
          size={iconSize.md}
          sx={{ transform: collapsed ? "rotate(-90deg)" : "none", transition: "transform 150ms" }}
        />
      </IconButton>
      <Typography
        component="span"
        noWrap
        sx={{
          fontSize: 13,
          fontWeight: 600,
          lineHeight: "22px",
          minWidth: 0,
          ...(color
            ? { px: 1, borderRadius: `${radius.chip}px`, bgcolor: color, color: inkOn(color) }
            : { color: "text.secondary", fontStyle: "italic" }),
        }}
      >
        {label}
      </Typography>
      <Typography
        component="span"
        sx={{ ml: 1, fontSize: 13, color: "text.secondary", fontVariantNumeric: "tabular-nums" }}
      >
        {count.toLocaleString()}
      </Typography>
    </Box>
  );
}

/** What the grid renders for a header row. */
export function GroupHeaderRow({ data }: { data?: GroupedRow<unknown> }) {
  const info = (data as { __group?: GroupInfo } | undefined)?.__group;
  return info ? <GroupHeader info={info} /> : null;
}
