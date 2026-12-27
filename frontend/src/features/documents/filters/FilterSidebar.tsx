import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize, layout } from "@/theme";
import CountBadge from "../CountBadge";
import { clearFilters, countFilters } from "../filters";
import FilterPanel, { type FilterPanelProps } from "./FilterPanel";

export interface FilterSidebarProps extends FilterPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The filters beside the list; collapses to a rail that still says how many are active. */
export default function FilterSidebar({ open, onOpenChange, ...panel }: FilterSidebarProps) {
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
    return (
      <Box
        component="aside"
        aria-label={t("filters.title")}
        sx={{ ...frame, width: layout.sidebarCollapsedWidth, pt: 1.5, display: "grid", justifyItems: "center", alignContent: "start", gap: 0.75 }}
      >
        <Tooltip title={label} placement="right">
          <IconButton aria-label={label} aria-expanded={false} onClick={() => onOpenChange(true)}>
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

  return (
    <Box
      component="aside"
      aria-label={t("filters.title")}
      sx={{ ...frame, width: layout.sidebarWidth, display: "flex", flexDirection: "column" }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          flexShrink: 0,
          height: 60,
          pl: 2,
          pr: 1,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Typography component="h2" sx={{ fontSize: 15, fontWeight: 600 }}>
          {t("filters.title")}
        </Typography>
        <Box sx={{ flex: 1 }} />
        {count > 0 && (
          <Button size="small" onClick={() => panel.onChange(clearFilters(panel.filters))}>
            {t("filters.clearAll")}
          </Button>
        )}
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
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", scrollbarWidth: "thin" }}>
        <FilterPanel {...panel} />
      </Box>
    </Box>
  );
}
