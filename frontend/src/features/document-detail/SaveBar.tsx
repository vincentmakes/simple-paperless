import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import type { DocumentForm } from "./useDocumentForm";

/** Save and Discard, there only while something changed. */
export default function SaveBar({ form }: { form: DocumentForm }) {
  const { t } = useTranslation("detail");
  if (!form.dirty) return null;
  return (
    <Box
      sx={{
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: 1,
        px: 2,
        py: 1.25,
        pb: "calc(10px + env(safe-area-inset-bottom))",
        borderTop: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
      }}
    >
      <Typography variant="body2" color="text.secondary" role="status" sx={{ flex: 1, minWidth: 0 }}>
        {t("actions.unsaved")}
      </Typography>
      <Button onClick={form.discard} disabled={form.saving}>
        {t("actions.discard")}
      </Button>
      <Button variant="contained" onClick={() => void form.save()} loading={form.saving}>
        {t("actions.save")}
      </Button>
    </Box>
  );
}
