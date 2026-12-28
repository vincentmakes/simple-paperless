import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize, layout } from "@/theme";
import ColumnsPanel, { type ColumnsPanelProps } from "../ColumnsPanel";
import CountBadge from "../CountBadge";
import { countFilters } from "../filters";
import type { SidebarTab } from "../prefs";
import FilterPanel, { type FilterPanelProps } from "./FilterPanel";
import PanelTabs from "./PanelTabs";

export interface FilterSidebarProps extends FilterPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  onClearAll: () => void;
  columns: ColumnsPanelProps;
  /** The saved views; `null` when the user may not see any. */
  views: ReactNode;
}

/**
 * Filters, columns and saved views beside the list; collapses to a rail that
 * still says how many filters are active.
 */
export default function FilterSidebar({
  open,
  onOpenChange,
  tab: chosen,
  onTabChange,
  onClearAll,
  columns,
  views,
  ...panel
}: FilterSidebarProps) {
  const { t } = useTranslation("documents");
  const count = countFilters(panel.filters);
  const frame = {
    flexShrink: 0,
    height: "100%",
    bgcolor: "background.paper",
    borderRight: 1,
    borderColor: "divider",
  } as const;

  if (!open) {
    const label = count ? t("filters.openWithCount", { count }) : t("filters.open");
    const show = () => {
      // The rail speaks of the filters, so that is what it opens.
      onTabChange("filters");
      onOpenChange(true);
    };
    return (
      <Box
        component="aside"
        aria-label={t("panelTabs.label")}
        sx={{ ...frame, width: layout.sidebarCollapsedWidth, pt: 1.5, display: "grid", justifyItems: "center", alignContent: "start", gap: 0.75 }}
      >
        <Tooltip title={label} placement="right">
          <IconButton aria-label={label} aria-expanded={false} onClick={show}>
            <MaterialSymbol
              icon="filter_alt"
              size={iconSize.md}
              color={count ? "primary.main" : "text.secondary"}
            />
          </IconButton>
        </Tooltip>
        {count > 0 && <CountBadge count={count} />}
      </Box>
    );
  }

  const tab = chosen === "views" && !views ? "filters" : chosen;
  const content = {
    filters: (
      <>
        {/* Always there: the first filter must not move what is under the pointer. */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            height: 40,
            pl: 2,
            pr: 1,
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {count ? t("filters.activeCount", { count }) : t("filters.noneActive")}
          </Typography>
          {count > 0 && (
            <Button size="small" onClick={onClearAll}>
              {t("filters.clearAll")}
            </Button>
          )}
        </Box>
        <FilterPanel {...panel} />
      </>
    ),
    columns: <ColumnsPanel {...columns} />,
    views,
  }[tab];

  return (
    <Box
      component="aside"
      aria-label={t("panelTabs.label")}
      sx={{ ...frame, width: layout.sidebarWidth, display: "flex", flexDirection: "column" }}
    >
      <PanelTabs
        value={tab}
        onChange={onTabChange}
        tabs={[
          {
            key: "filters",
            label: t("panelTabs.filters"),
            mark: count ? t("filters.activeCount", { count }) : undefined,
          },
          {
            key: "columns",
            label: t("panelTabs.columns"),
            mark: columns.onReset ? t("panelTabs.changed") : undefined,
          },
          ...(views ? [{ key: "views" as const, label: t("panelTabs.views") }] : []),
        ]}
        action={
          <Tooltip title={t("filters.collapse")}>
            <IconButton
              size="small"
              aria-label={t("filters.collapse")}
              aria-expanded
              onClick={() => onOpenChange(false)}
              sx={{ color: "text.secondary" }}
            >
              <MaterialSymbol icon="chevron_left" size={iconSize.md} />
            </IconButton>
          </Tooltip>
        }
      >
        {content}
      </PanelTabs>
    </Box>
  );
}
