import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useAuth } from "@/hooks/useAuth";
import { iconSize } from "@/theme";
import OptionRow from "./filters/OptionRow";
import type { ColumnId } from "./prefs";
import { useColumnLabels } from "./useColumnText";

export interface ColumnsPanelProps {
  order: readonly ColumnId[];
  hidden: readonly ColumnId[];
  onHiddenChange: (hidden: ColumnId[]) => void;
  /** Back to the default order, widths and columns; `null` when nothing was changed. */
  onReset: (() => void) | null;
}

/** Which columns the list has, in their order. */
export default function ColumnsPanel({ order, hidden, onHiddenChange, onReset }: ColumnsPanelProps) {
  const { t } = useTranslation("documents");
  const { can } = useAuth();
  const labels = useColumnLabels();
  const offered = order.filter((id) => id !== "storage_path" || can("view_storagepath"));
  const toggle = (id: ColumnId) =>
    onHiddenChange(hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id]);

  return (
    <Box sx={{ px: 2, py: 1.5 }}>
      <Box role="group" aria-label={t("columnsPanel.title")}>
        {offered.map((id) => (
          <OptionRow
            key={id}
            label={labels[id]}
            checked={!hidden.includes(id)}
            boldWhenChecked={false}
            // The title is what a row is known by.
            disabled={id === "title"}
            onChange={() => toggle(id)}
          />
        ))}
      </Box>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 1.5 }}>
        {t("columnsPanel.hint")}
      </Typography>
      <Button
        size="small"
        disabled={!onReset}
        onClick={() => onReset?.()}
        startIcon={<MaterialSymbol icon="undo" size={iconSize.sm} />}
        sx={{ mt: 1, ml: -0.625 }}
      >
        {t("columnsPanel.reset")}
      </Button>
    </Box>
  );
}
