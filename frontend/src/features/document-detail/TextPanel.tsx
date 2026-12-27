import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import EmptyState from "@/components/EmptyState";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useNotify } from "@/hooks/useNotify";
import { iconSize } from "@/theme";
import { copyText } from "./copyText";

/** The text Paperless-ngx read from the document. */
export default function TextPanel({ content }: { content: string }) {
  const { t } = useTranslation("detail");
  const notify = useNotify();
  const text = content.trim();
  if (!text) {
    return <EmptyState icon="notes" title={t("text.emptyTitle")} hint={t("text.emptyHint")} />;
  }
  const copy = async () => {
    if (await copyText(text)) notify.success(t("text.copied"));
    else notify.error(t("text.copyFailed"));
  };
  return (
    <Box sx={{ p: { xs: 2, sm: 2.5 }, maxWidth: 760 }}>
      <Button
        variant="outlined"
        size="small"
        onClick={() => void copy()}
        startIcon={<MaterialSymbol icon="content_copy" size={iconSize.xs} />}
        sx={{ mb: 2 }}
      >
        {t("text.copy")}
      </Button>
      <Typography
        variant="body2"
        component="div"
        sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.7 }}
      >
        {text}
      </Typography>
    </Box>
  );
}
