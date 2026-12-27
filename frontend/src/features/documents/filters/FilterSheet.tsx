import Button from "@mui/material/Button";
import { useTranslation } from "react-i18next";
import BottomSheet from "../BottomSheet";
import { clearFilters, countFilters } from "../filters";
import FilterPanel, { type FilterPanelProps } from "./FilterPanel";

export interface FilterSheetProps extends FilterPanelProps {
  open: boolean;
  onClose: () => void;
  /** Matching documents; `null` while they are being counted. */
  total: number | null;
}

/** The filters on a phone. They apply at once; the button only leads back to the list. */
export default function FilterSheet({ open, onClose, total, ...panel }: FilterSheetProps) {
  const { t } = useTranslation("documents");
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t("filters.title")}
      headerAction={
        countFilters(panel.filters) > 0 && (
          <Button onClick={() => panel.onChange(clearFilters(panel.filters))}>
            {t("filters.clearAll")}
          </Button>
        )
      }
      footer={
        <Button variant="contained" size="large" fullWidth onClick={onClose} loading={total === null}>
          {t("filters.show", { count: total ?? 0 })}
        </Button>
      }
    >
      <FilterPanel {...panel} />
    </BottomSheet>
  );
}
