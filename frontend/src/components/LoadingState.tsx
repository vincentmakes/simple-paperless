import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import { useTranslation } from "react-i18next";

/** A centred spinner for a page or panel without content yet. */
export default function LoadingState({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <Box
      role="status"
      sx={{ display: "grid", placeItems: "center", height: "100%", minHeight: 200 }}
    >
      <CircularProgress size={32} aria-label={label ?? t("states.loading")} />
    </Box>
  );
}
