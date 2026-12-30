import Button from "@mui/material/Button";
import { lazy, Suspense, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import EmptyState from "@/components/EmptyState";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";
import type { PreviewKind } from "./previewKind";
import PreviewSkeleton from "./PreviewSkeleton";
import type { FileRotation, QuarterTurn } from "./PreviewToolbar";

// pdf.js is large: only a document that is opened pays for it.
const PdfPreview = lazy(() => import("./PdfPreview"));
const ImagePreview = lazy(() => import("./ImagePreview"));

export interface FilePreviewProps {
  kind: PreviewKind;
  /** Where the file to show is fetched from. */
  url: string;
  downloadUrl: string;
  title: string;
  /** Left out where the file cannot be turned. The turned one is expected at another `url`. */
  rotation?: FileRotation;
}

/** A file, shown as well as the browser can. Fills its parent. */
export default function FilePreview({ kind, url, downloadUrl, title, rotation }: FilePreviewProps) {
  const { t } = useTranslation("detail");
  // The turned file is another one, and comes with a toolbar of its own: the focus goes along.
  const pressed = useRef<QuarterTurn | null>(null);
  const turnable = rotation !== undefined;
  useEffect(() => {
    if (!turnable) pressed.current = null;
  }, [turnable]);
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
      <Preview key={url} url={url} title={title} download={download} rotation={rotation && { ...rotation, pressed }} />
    </Suspense>
  );
}
