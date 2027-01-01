import { useMemo } from "react";
import { useTranslation } from "react-i18next";

/**
 * AG Grid's own texts, translated: those a document list can surface, all of
 * them for screen readers. Filters, menus, overlays and the grid's own "select
 * all" are not in use; turning one on needs its texts here.
 */
export function useGridLocaleText(): Record<string, string> {
  const { t } = useTranslation("documents");
  return useMemo(
    () => ({
      ariaRowToggleSelection: t("grid.toggleRow"),
      ariaRowSelectionDisabled: t("grid.rowLocked"),
      ariaRowSelect: t("grid.selectRow"),
      ariaRowDeselect: t("grid.deselectRow"),
      ariaChecked: t("grid.checked"),
      ariaUnchecked: t("grid.unchecked"),
      ariaSortableColumn: t("grid.sortHint"),
      // The grid fills in its own placeholders.
      ariaLabelWithState: t("grid.labelWithState", { label: "${label}", state: "${state}" }),
      ariaAnnouncementSeparator: t("grid.hintSeparator"),
    }),
    [t],
  );
}
