import Button from "@mui/material/Button";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import EmptyState from "@/components/EmptyState";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";
import type { PreviewKind } from "./previewKind";
import PreviewSkeleton from "./PreviewSkeleton";

// pdf.js is large: only a document that is opened pays for it.
const PdfPreview = lazy(() => import("./PdfPreview"));
const ImagePreview = lazy(() => import("./ImagePreview"));

export interface FilePreviewProps {
  kind: PreviewKind;
  /** Where the file to show is fetched from. */
  url: string;
  downloadUrl: string;
  title: string;
}

/** A file, shown as well as the browser can. Fills its parent. */
export default function FilePreview({ kind, url, downloadUrl, title }: FilePreviewProps) {
  const { t } = useTranslation("detail");
  const download = (
    <Button
      variant="outlined"
      href={downloadUrl}
      download
      startIcon={<MaterialSymbol icon="download" size={iconSize.sm} />}
    >
      {t("actions.download")}
    </Button>
  );
  if (kind === "none") {
    return (
      <EmptyState
        icon="visibility_off"
        title={t("preview.noneTitle")}
        hint={t("preview.noneHint")}
        action={download}
      />
    );
  }
  const Preview = kind === "pdf" ? PdfPreview : ImagePreview;
  return (
    <Suspense fallback={<PreviewSkeleton />}>
      <Preview key={url} url={url} title={title} download={download} />
    </Suspense>
  );
}
