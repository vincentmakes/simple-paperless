import Box from "@mui/material/Box";
import Skeleton from "@mui/material/Skeleton";
import { useTranslation } from "react-i18next";

/** The outline of a page while the file is on its way. */
export default function PreviewSkeleton() {
  const { t } = useTranslation("detail");
  return (
    <Box
      role="status"
      aria-label={t("preview.loading")}
      sx={{ height: "100%", overflow: "hidden", p: { xs: 1, sm: 2 } }}
    >
      <Skeleton
        variant="rectangular"
        sx={{ width: "100%", maxWidth: 1100, mx: "auto", height: "auto", aspectRatio: "1 / 1.414", borderRadius: 1 }}
      />
    </Box>
  );
}
