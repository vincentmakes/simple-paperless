import Box from "@mui/material/Box";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import TagChips from "@/components/TagChips";
import { useAuth } from "@/hooks/useAuth";
import { formatDate } from "@/lib/dates";
import { iconSize } from "@/theme";
import type { DocumentRow } from "@/types";
import { useCellNames } from "../useColumnText";
import PreviewFields from "./PreviewFields";
import PreviewTags from "./PreviewTags";
import type { QuickEdit } from "./useQuickEdit";

export interface PreviewDetailsProps {
  edit: QuickEdit;
  editable: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** What is known about the document, below its title: to change, or in one line to read. */
export default function PreviewDetails({ edit, editable, open, onOpenChange }: PreviewDetailsProps) {
  const { t } = useTranslation("documents");
  const { sortTags } = useCellNames();
  const id = useId();
  const { document } = edit;

  if (!editable) {
    return (
      <Box sx={{ pr: 1, pb: 0.75 }}>
        <Summary document={document} />
        {document.tags.length > 0 && (
          <Box sx={{ mt: 0.75 }}>
            <TagChips tagIds={sortTags(document.tags)} />
          </Box>
        )}
      </Box>
    );
  }
  const label = open ? t("preview.hideDetails") : t("preview.showDetails");
  return (
    <>
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1, pb: open ? 0 : 0.25 }}>
        <Box sx={{ flex: 1, minWidth: 0, py: 0.5 }}>
          {open ? <PreviewTags edit={edit} /> : <Summary document={document} />}
        </Box>
        <Tooltip title={label}>
          <IconButton
            size="small"
            aria-label={label}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => onOpenChange(!open)}
            sx={{ color: "text.secondary" }}
          >
            <MaterialSymbol
              icon="keyboard_arrow_down"
              size={iconSize.md}
              sx={({ transitions }) => ({
                transform: open ? "rotate(180deg)" : "none",
                transition: transitions.create("transform", { duration: transitions.duration.shortest }),
              })}
            />
          </IconButton>
        </Tooltip>
      </Box>
      <Collapse in={open} id={id} unmountOnExit>
        <Box sx={{ pt: 1.25, pr: 1, pb: 1 }}>
          <PreviewFields edit={edit} />
        </Box>
      </Collapse>
    </>
  );
}

/** "Aqua Water · Invoice · Jan 15, 2026 · Finance/Bank" */
function Summary({ document }: { document: DocumentRow }) {
  const { name } = useCellNames();
  const { can } = useAuth();
  const storagePath = can("view_storagepath") && name("storagePaths", document.storage_path);
  const text = [
    name("correspondents", document.correspondent),
    name("documentTypes", document.document_type),
    formatDate(document.created),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Box sx={{ display: "flex", alignItems: "center", color: "text.secondary" }}>
      <Typography variant="body2" noWrap title={text}>
        {text}
      </Typography>
      {storagePath && (
        <>
          <Typography variant="body2" sx={{ whiteSpace: "pre" }}>
            {" · "}
          </Typography>
          {/* Says what the name is of; "Not visible to you" needs it most. */}
          <MaterialSymbol icon="folder" size={iconSize.xs} sx={{ mr: 0.5 }} />
          <Typography variant="body2" noWrap title={storagePath} sx={{ minWidth: 48 }}>
            {storagePath}
          </Typography>
        </>
      )}
    </Box>
  );
}
