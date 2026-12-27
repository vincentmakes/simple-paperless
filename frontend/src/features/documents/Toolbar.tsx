import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import GroupByMenu from "@/components/grid/GroupByMenu";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";
import ColumnsMenu, { type ColumnsMenuProps } from "./ColumnsMenu";
import SearchField from "./SearchField";
import type { ListControls } from "./listControls";

export interface ToolbarProps extends ListControls {
  columns: Omit<ColumnsMenuProps, "compact">;
  /** Too narrow for words on the buttons. */
  compact: boolean;
}

export default function Toolbar(props: ToolbarProps) {
  const { t } = useTranslation("documents");
  const { compact, axes, groupBy, countText, relevance } = props;
  const iconButton = (icon: IconName, label: string, onClick: () => void) => (
    <Tooltip title={label}>
      <IconButton aria-label={label} onClick={onClick} sx={{ color: "text.secondary" }}>
        <MaterialSymbol icon={icon} size={iconSize.md} />
      </IconButton>
    </Tooltip>
  );
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, color: "text.secondary" }}>
      <SearchField
        value={props.search}
        onChange={props.onSearchChange}
        shortcutHint={!compact}
        sx={{ flex: "1 1 200px", minWidth: 130, maxWidth: 420 }}
      />
      <Typography
        role="status"
        noWrap
        sx={{ fontSize: 13, flexShrink: 0, ml: 0.5, fontVariantNumeric: "tabular-nums" }}
      >
        {countText}
      </Typography>
      {relevance === "active" && !compact && (
        <Typography noWrap sx={{ fontSize: 13, flexShrink: 1, minWidth: 0, ml: -0.25 }}>
          · {t("sort.byRelevance")}
        </Typography>
      )}
      {relevance === "available" && (
        <Button size="small" onClick={props.onSortByRelevance} sx={{ whiteSpace: "nowrap" }}>
          {t("sort.useRelevance")}
        </Button>
      )}
      <Box sx={{ flex: "1 0 0px" }} />
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, flexShrink: 0 }}>
        {groupBy !== null && (
          <>
            {iconButton("unfold_more", t("grid.expandAll"), props.onExpandAll)}
            {iconButton("unfold_less", t("grid.collapseAll"), props.onCollapseAll)}
          </>
        )}
        <GroupByMenu
          axes={axes}
          value={groupBy}
          onChange={props.onGroupByChange}
          nesting={props.nesting}
          compact={compact}
        />
        <ColumnsMenu {...props.columns} compact={compact} />
        {iconButton("refresh", t("toolbar.refresh"), props.onRefresh)}
      </Box>
    </Box>
  );
}
