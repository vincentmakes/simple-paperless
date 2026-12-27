import Box from "@mui/material/Box";
import type { ICellRendererParams } from "ag-grid-community";
import TruncatedText from "@/components/grid/TruncatedText";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import TagChips from "@/components/TagChips";
import { iconSize } from "@/theme";
import type { DocumentRow } from "@/types";
import { useCellNames } from "./useColumnText";

type CellParams = ICellRendererParams<DocumentRow>;

function fileIcon(mimeType: string | null): IconName {
  if (mimeType === "application/pdf") return "picture_as_pdf";
  if (mimeType?.startsWith("image/")) return "image";
  return "description";
}

export function TitleCell({ data }: CellParams) {
  if (!data) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, height: "100%", minWidth: 0 }}>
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
