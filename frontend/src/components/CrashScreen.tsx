import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { useTranslation } from "react-i18next";
import EmptyState from "./EmptyState";

/** What is left when rendering failed. */
export default function CrashScreen() {
  const { t } = useTranslation();
  return (
    <Box role="alert" sx={{ height: "100dvh" }}>
      <EmptyState
        icon="error"
        tone="error"
        title={t("crash.title")}
        hint={t("crash.hint")}
        action={
          <Button variant="contained" onClick={() => window.location.reload()}>
            {t("actions.reload")}
          </Button>
        }
      />
    </Box>
  );
}
