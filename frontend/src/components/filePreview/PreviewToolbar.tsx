import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { iconSize, radius } from "@/theme";

export interface PreviewToolbarProps {
  /** Counts from 1. Left out for a file without pages, such as a photo. */
  page?: { current: number; count: number };
  scale: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  fitted: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}

/** The controls floating over the file. */
export default function PreviewToolbar({
  page,
  scale,
  canZoomIn,
  canZoomOut,
  fitted,
  onZoomIn,
  onZoomOut,
  onFit,
}: PreviewToolbarProps) {
  const { t } = useTranslation("detail");
  const button = (icon: IconName, label: string, onClick: () => void, disabled: boolean) => (
    <Tooltip title={label}>
      {/* A disabled button shows no tooltip of its own. */}
      <span>
        <IconButton
          size="small"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
          sx={{ borderRadius: `${radius.pill}px` }}
        >
          <MaterialSymbol icon={icon} size={iconSize.md} />
        </IconButton>
      </span>
    </Tooltip>
  );
  return (
    <Paper
      role="toolbar"
      aria-label={t("preview.toolbar")}
      elevation={6}
      sx={{
        position: "absolute",
        bottom: 16,
        left: "50%",
        transform: "translateX(-50%)",
        display: "flex",
        alignItems: "center",
        gap: 0.25,
        px: 0.75,
        py: { xs: 0, sm: 0.5 },
        border: 1,
        borderColor: "divider",
        borderRadius: `${radius.pill}px`,
        whiteSpace: "nowrap",
      }}
    >
      {page && (
        <>
          <Typography
            variant="body2"
            data-testid="preview-page"
            sx={{ px: 1.25, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}
          >
            {t("preview.pageOf", { page: page.current, count: page.count })}
          </Typography>
          <Divider orientation="vertical" flexItem sx={{ my: { xs: 1.25, sm: 0.5 }, mr: 0.25 }} />
        </>
      )}
      {button("zoom_out", t("preview.zoomOut"), onZoomOut, !canZoomOut)}
      <Typography
        variant="body2"
        data-testid="preview-zoom"
        color="text.secondary"
        sx={{ minWidth: 44, textAlign: "center", fontVariantNumeric: "tabular-nums" }}
      >
        {t("preview.percent", { percent: Math.round(scale * 100) })}
      </Typography>
      {button("zoom_in", t("preview.zoomIn"), onZoomIn, !canZoomIn)}
      {button("fit_width", t("preview.fitWidth"), onFit, fitted)}
    </Paper>
  );
}
