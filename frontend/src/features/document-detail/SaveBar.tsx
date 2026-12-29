import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";
import type { DocumentForm } from "./useDocumentForm";

interface Props {
  form: DocumentForm;
  /** Save, take the document out of the inbox and go on. Left out when it is not in the inbox. */
  onDone?: () => void;
}

/**
 * Save and Discard while something is changed, and Done while the document is in the inbox. Done is
 * the main action then: Save keeps the document where it is.
 */
export default function SaveBar({ form, onDone }: Props) {
  const { t } = useTranslation("detail");
  const { dirty, saving } = form;
  if (!dirty && !onDone) return null;
  return (
    <Box
      sx={{
        flexShrink: 0,
        display: "flex",
        // The buttons stay side by side; without room beside them, the text goes above.
        flexWrap: "wrap",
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
      <Typography
        variant="body2"
        color="text.secondary"
        role="status"
        sx={{ flex: "1 1 84px", minWidth: 0 }}
      >
        {dirty ? t("actions.unsaved") : t("actions.inInbox")}
      </Typography>
      <Box sx={{ display: "flex", gap: 1, ml: "auto" }}>
        {dirty && (
          <>
            <Button onClick={form.discard} disabled={saving !== null}>
              {t("actions.discard")}
            </Button>
            <Button
              variant={onDone ? "outlined" : "contained"}
              onClick={() => void form.save()}
              loading={saving === "save"}
              disabled={saving !== null}
            >
              {t("actions.save")}
            </Button>
          </>
        )}
        {onDone && (
          <Button
            variant="contained"
            onClick={onDone}
            loading={saving === "done"}
            disabled={saving !== null}
            startIcon={<MaterialSymbol icon="check" size={iconSize.sm} />}
          >
            {t("actions.done")}
          </Button>
        )}
      </Box>
    </Box>
  );
}
