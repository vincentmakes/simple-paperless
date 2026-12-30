import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useIsPhone } from "@/hooks/useViewport";
import { iconSize, radius } from "@/theme";
import AnalyseAgainButton from "./AnalyseAgainButton";
import { ANALYSE_AGAIN_ICON } from "./analyseAgainIcon";
import { REMOVE_FROM_INBOX_ICON } from "./removeFromInboxIcon";
import type { DocumentForm } from "./useDocumentForm";
import WaitingForAnalysis from "./WaitingForAnalysis";

interface Props {
  form: DocumentForm;
  /** Take the document out of the inbox and go on. Left out when that is not possible. */
  onDone?: () => void;
  /** Have an AI tool analyse the document again; `waiting` when it was asked to. Left out when that is not possible. */
  analysis?: (() => void) | "waiting";
}

/**
 * Save and Discard while something is changed; otherwise "Remove from inbox", if the document is in it. Never
 * both: two filled buttons that finish an edit, side by side, were hard to tell apart. "Analyse again"
 * finishes nothing, so it is outlined and may stand beside the latter.
 */
export default function SaveBar({ form, onDone, analysis }: Props) {
  const { t } = useTranslation("detail");
  const { dirty, saving } = form;
  // Which of the two shows that it is running.
  const [pressed, setPressed] = useState<"done" | "analysis" | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    // Refused. Another analysis that begins later is not what was pressed for here.
    if (!saving) asked.current = false;
  }, [saving]);
  const isPhone = useIsPhone();
  const waiting = analysis === "waiting";
  if (!dirty && !onDone && !analysis) return null;
  const analyse = {
    onClick: () => {
      asked.current = true;
      setPressed("analysis");
      if (typeof analysis === "function") analysis();
    },
    disabled: saving,
    loading: saving && pressed === "analysis",
  };
  return (
    <Box
      sx={{
        flexShrink: 0,
        display: "flex",
        // The buttons stay side by side; without room for the whole text beside them, it goes above.
        flexWrap: "wrap",
        alignItems: "center",
        gap: 1,
        // As the form above it, so that their edges are in line.
        px: { xs: 2, sm: 2.5 },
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
        sx={{ flex: "1 1 auto", minWidth: 0 }}
      >
        {dirty ? t("actions.unsaved") : onDone && t("actions.inInbox")}
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1, ml: "auto" }}>
        {dirty ? (
          <>
            <Button onClick={form.discard} disabled={saving}>
              {t("actions.discard")}
            </Button>
            <Button variant="contained" onClick={() => void form.save()} loading={saving}>
              {t("actions.save")}
            </Button>
          </>
        ) : (
          <>
            {waiting && <WaitingForAnalysis asked={asked} />}
            {typeof analysis === "function" &&
              // In words, it would not fit on one line with the rest.
              (isPhone ? (
                <AnalyseAgainButton {...analyse} />
              ) : (
                <Button
                  {...analyse}
                  variant="outlined"
                  sx={{ borderRadius: `${radius.pill}px`, whiteSpace: "nowrap" }}
                  startIcon={<MaterialSymbol icon={ANALYSE_AGAIN_ICON} size={iconSize.sm} />}
                >
                  {t("actions.analyse")}
                </Button>
              ))}
            {onDone && (
              <Button
                variant="contained"
                color="success"
                sx={{ borderRadius: `${radius.pill}px`, whiteSpace: "nowrap" }}
                onClick={() => {
                  setPressed("done");
                  onDone();
                }}
                disabled={saving}
                loading={saving && pressed === "done"}
                startIcon={<MaterialSymbol icon={REMOVE_FROM_INBOX_ICON} size={iconSize.sm} />}
              >
                {t("actions.done")}
              </Button>
            )}
          </>
        )}
      </Box>
    </Box>
  );
}
