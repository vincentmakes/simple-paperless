import Box from "@mui/material/Box";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PageSize } from "./pageLayout";
import PreviewError from "./PreviewError";
import PreviewSkeleton from "./PreviewSkeleton";
import type { ToolbarRotation } from "./PreviewToolbar";
import { UnreadableFileError } from "./unreadableFile";
import ZoomViewport from "./ZoomViewport";

interface Props {
  url: string;
  title: string;
  download: ReactNode;
  rotation?: ToolbarRotation;
}

export default function ImagePreview({ url, title, download, rotation }: Props) {
  const { t } = useTranslation("detail");
  const [pages, setPages] = useState<PageSize[] | null>(null);
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <PreviewError
        // An <img> does not say why it failed.
        error={new UnreadableFileError("damaged")}
        onRetry={() => setFailed(false)}
        download={download}
      />
    );
  }
  if (!pages) {
    return (
      <>
        <PreviewSkeleton />
        <img
          src={url}
          alt=""
          hidden
          data-testid="preview-probe"
          onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
            setPages([{ width: naturalWidth, height: naturalHeight }])
          }
          onError={() => setFailed(true)}
        />
      </>
    );
  }
  return (
    <ZoomViewport
      label={t("preview.label", { title })}
      pages={pages}
      rotation={rotation}
      renderPage={() => (
        <Box
          component="img"
          src={url}
          alt={title}
          draggable={false}
          sx={{ display: "block", width: "100%", height: "100%" }}
        />
      )}
    />
  );
}
