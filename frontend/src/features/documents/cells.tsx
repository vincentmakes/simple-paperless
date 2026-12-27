import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import type { ICellRendererParams } from "ag-grid-community";
import { useContext } from "react";
import { useTranslation } from "react-i18next";
import TruncatedText from "@/components/grid/TruncatedText";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import TagChips from "@/components/TagChips";
import { iconSize } from "@/theme";
import type { DocumentRow } from "@/types";
import { PreviewContext } from "./previewContext";
import { useCellNames } from "./useColumnText";

type CellParams = ICellRendererParams<DocumentRow>;

function fileIcon(mimeType: string | null): IconName {
  if (mimeType === "application/pdf") return "picture_as_pdf";
  if (mimeType?.startsWith("image/")) return "image";
  return "description";
}

/** The grid leaves its clicks alone: see `useRowGrouping`. */
function PreviewButton({ data }: { data: DocumentRow }) {
  const { t } = useTranslation("documents");
  const { shownId, toggle } = useContext(PreviewContext);
  const shown = shownId === data.id;
  return (
    <Tooltip title={t("preview.show")}>
      <IconButton
        size="small"
        aria-label={t("preview.show")}
        aria-pressed={shown}
        onClick={() => toggle(data)}
        sx={{
          p: 0.5,
          ml: -0.5,
          color: shown ? "primary.main" : "text.secondary",
          // A near miss must not open the document.
          "&::after": { content: '""', position: "absolute", inset: "-8px -4px" },
        }}
      >
        <MaterialSymbol icon="visibility" size={iconSize.md} />
      </IconButton>
    </Tooltip>
  );
}

export function TitleCell({ data }: CellParams) {
  if (!data) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, height: "100%", minWidth: 0 }}>
      <PreviewButton data={data} />
      <MaterialSymbol icon={fileIcon(data.mime_type)} size={iconSize.md} color="text.secondary" />
      <TruncatedText text={data.title} sx={{ fontWeight: 500 }} />
    </Box>
  );
}

export function TextCell({ valueFormatted }: CellParams) {
  return <TruncatedText text={valueFormatted ?? ""} />;
}

export function TagsCell({ data }: CellParams) {
  const { sortTags } = useCellNames();
  if (!data) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "center", height: "100%", minWidth: 0 }}>
      <TagChips tagIds={sortTags(data.tags)} />
    </Box>
  );
}
