import Button from "@mui/material/Button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import BottomSheet from "../BottomSheet";
import { countFilters } from "../filters";
import type { SidebarTab } from "../prefs";
import FilterPanel, { type FilterPanelProps } from "./FilterPanel";
import PanelTabs from "./PanelTabs";

export interface FilterSheetProps extends FilterPanelProps {
  open: boolean;
  onClose: () => void;
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  onClearAll: () => void;
  /** Matching documents; `null` while they are being counted. */
  total: number | null;
  /** The saved views; `null` when the user may not see any. */
  views: ReactNode;
}

/**
 * The filters and the saved views on a phone. Filters apply at once; the button
 * only leads back to the list. Phone rows have no columns, so there is no tab for them.
 */
export default function FilterSheet({
  open,
  onClose,
  tab,
  onTabChange,
  onClearAll,
  total,
  views,
  ...panel
}: FilterSheetProps) {
  const { t } = useTranslation("documents");
  const count = countFilters(panel.filters);
  const showsViews = tab === "views" && Boolean(views);
  const filters = <FilterPanel {...panel} />;
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      // The tabs stay under the finger when the other one has less to show.
      tall={Boolean(views)}
      title={views ? t("filters.titleWithViews") : t("filters.title")}
      headerAction={
        !showsViews && count > 0 && <Button onClick={onClearAll}>{t("filters.clearAll")}</Button>
      }
      footer={
        !showsViews && (
          <Button variant="contained" size="large" fullWidth onClick={onClose} loading={total === null}>
            {t("filters.show", { count: total ?? 0 })}
          </Button>
        )
      }
    >
      {views ? (
        <PanelTabs
          flow
          value={showsViews ? "views" : "filters"}
          onChange={onTabChange}
          tabs={[
            {
              key: "filters",
              label: t("panelTabs.filters"),
              mark: count ? t("filters.activeCount", { count }) : undefined,
            },
            { key: "views", label: t("panelTabs.views") },
          ]}
        >
          {showsViews ? views : filters}
        </PanelTabs>
      ) : (
        filters
      )}
    </BottomSheet>
  );
}
