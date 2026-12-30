import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";

/**
 * In place of "Analyse again" while the document has the tag. When the AI tool takes the tag off is
 * its own affair: nobody asks for that here, so this stays until the document is read again.
 */
export default function WaitingForAnalysis({ ref }: { ref?: Ref<HTMLElement> }) {
  const { t } = useTranslation("detail");
  return (
    <Box
      ref={ref}
      // For the focus of the button that was here.
      tabIndex={-1}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 0.75,
        color: "text.secondary",
        whiteSpace: "nowrap",
        "&:focus-visible": { outline: "none" },
      }}
    >
      <MaterialSymbol icon="hourglass_empty" size={iconSize.sm} />
      <Typography variant="body2" component="span">
        {t("actions.waiting")}
      </Typography>
    </Box>
  );
}
