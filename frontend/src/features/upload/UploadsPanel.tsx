import Box from "@mui/material/Box";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMatch } from "react-router";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useIsPhone } from "@/hooks/useViewport";
import { iconSize, layout, radius } from "@/theme";
import UploadList, { type UploadListProps } from "./UploadList";
import { summarize } from "./uploadQueue";
import { useSummaryText } from "./useSummaryText";

interface Props extends UploadListProps {
  onDismiss: () => void;
}

/** What is left of the dialog once it is closed: the uploads, out of the way. */
export default function UploadsPanel({ onDismiss, ...list }: Props) {
  const { t } = useTranslation("upload");
  const isPhone = useIsPhone();
  const [expanded, setExpanded] = useState(false);
  const summaryText = useSummaryText();
  const summary = summarize(list.items);
  const working = summary.sending + summary.processing > 0;
  const listId = useId();

  // Stay clear of what else lives in the bottom corners: the Save bar and
  // the zoom controls of an open document, and the round upload button over the list on phones.
  const documentOpen = useMatch("/documents/:id") !== null;
  const uploadButton = useMatch("/documents") !== null && !expanded;
  const place = isPhone
    ? {
        left: 8,
        right: uploadButton ? 88 : 8,
        bottom: `calc(${layout.bottomNavHeight + 12}px + env(safe-area-inset-bottom))`,
      }
    : { width: 360, ...(documentOpen ? { left: 16, bottom: 72 } : { right: 16, bottom: 16 }) };

  // An open document covers a phone's whole screen, this panel included.
  if (isPhone && documentOpen) return null;

  const icon = working ? "upload" : summary.failed > 0 ? "error" : "check_circle";
  const color = working ? "primary.main" : summary.failed > 0 ? "error.main" : "success.main";

  return (
    <Paper
      component="section"
      aria-label={t("panel.label")}
      elevation={8}
      sx={(theme) => ({
        position: "fixed",
        ...place,
        // Over the preview beside the list, which is a drawer, and the bulk bar on it.
        zIndex: theme.zIndex.drawer + 2,
        border: 1,
        borderColor: "divider",
        borderRadius: `${radius.surface}px`,
        overflow: "hidden",
      })}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, pl: 1.75, pr: 0.75, minHeight: 52 }}>
        <MaterialSymbol icon={icon} size={iconSize.lg - 2} color={color} />
        <Typography variant="body2" role="status" noWrap sx={{ flex: 1, minWidth: 0, fontWeight: 600 }}>
          {summaryText(summary)}
        </Typography>
        <Box sx={{ display: "flex", flexShrink: 0 }}>
          <IconButton
            size="small"
            aria-label={expanded ? t("panel.collapse") : t("panel.expand")}
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((open) => !open)}
          >
            <MaterialSymbol
              icon={expanded ? "keyboard_arrow_down" : "keyboard_arrow_up"}
              size={iconSize.md}
            />
          </IconButton>
          {!working && (
            <IconButton size="small" aria-label={t("panel.dismiss")} onClick={onDismiss}>
              <MaterialSymbol icon="close" size={iconSize.md} />
            </IconButton>
          )}
        </Box>
      </Box>
      {working && (
        <LinearProgress
          aria-label={t("panel.label")}
          variant="determinate"
          value={summary.progress * 100}
          sx={{ height: 3 }}
        />
      )}
      <Collapse in={expanded} id={listId} unmountOnExit>
        <Box
          sx={{
            maxHeight: "min(320px, 45dvh)",
            overflow: "auto",
            px: 1.75,
            py: 0.5,
            borderTop: working ? 0 : 1,
            borderColor: "divider",
          }}
        >
          <UploadList {...list} />
        </Box>
      </Collapse>
    </Paper>
  );
}
