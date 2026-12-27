import Box from "@mui/material/Box";
import Fade from "@mui/material/Fade";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize, radius } from "@/theme";

/** Covers the window while files hover over it. Never catches the drag itself. */
export default function DropOverlay({ open }: { open: boolean }) {
  const { t } = useTranslation("upload");
  return (
    <Fade in={open} unmountOnExit>
      <Box
        data-testid="drop-overlay"
        role="status"
        sx={(theme) => ({
          position: "fixed",
          inset: 0,
          zIndex: theme.zIndex.tooltip + 1,
          pointerEvents: "none",
          p: { xs: 1.5, sm: 3 },
          bgcolor: alpha(theme.palette.background.default, 0.8),
          backdropFilter: "blur(6px)",
        })}
      >
        <Box
          sx={(theme) => ({
            height: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            border: `2px dashed ${theme.palette.primary.main}`,
            borderRadius: `${radius.surface}px`,
            bgcolor: alpha(theme.palette.primary.main, 0.08),
          })}
        >
          <Box
            sx={{
              display: "grid",
              placeItems: "center",
              width: 88,
              height: 88,
              mb: 2.5,
              borderRadius: "50%",
              bgcolor: "primary.main",
              color: "primary.contrastText",
              boxShadow: 6,
            }}
          >
            <MaterialSymbol icon="upload" size={iconSize.hero} />
          </Box>
          <Typography variant="h5" component="p">
            {t("drop.overlayTitle")}
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {t("drop.overlayHint")}
          </Typography>
        </Box>
      </Box>
    </Fade>
  );
}
