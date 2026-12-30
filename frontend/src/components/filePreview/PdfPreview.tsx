import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { isAbortError } from "@/api/client";
import type { PageSize } from "./pageLayout";
import PdfPageCanvas from "./PdfPageCanvas";
import { openPdf, type PdfFile } from "./pdfjs";
import PreviewError from "./PreviewError";
import PreviewSkeleton from "./PreviewSkeleton";
import type { ToolbarRotation } from "./PreviewToolbar";
import ZoomViewport from "./ZoomViewport";

interface Props {
  url: string;
  title: string;
  download: ReactNode;
  rotation?: ToolbarRotation;
}

type State =
  | { status: "loading" }
  | { status: "failed"; error: unknown }
  | { status: "ready"; file: PdfFile; firstPage: PageSize };

export default function PdfPreview({ url, title, download, rotation }: Props) {
  const { t } = useTranslation("detail");
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [sizes, setSizes] = useState<ReadonlyMap<number, PageSize>>(new Map());

  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    setSizes(new Map());
    const loading = openPdf(url);
    const open = async () => {
      try {
        const file = await loading.file;
        const { width, height } = await file.page(0);
        if (current) setState({ status: "ready", file, firstPage: { width, height } });
      } catch (error) {
        if (current && !isAbortError(error)) setState({ status: "failed", error });
      }
    };
    void open();
    return () => {
      current = false;
      loading.destroy();
    };
  }, [url, attempt]);

  // Until a page is looked at, it is taken to be as large as the first one.
  const pages = useMemo<PageSize[]>(
    () =>
      state.status === "ready"
        ? Array.from({ length: state.file.pageCount }, (_, i) => sizes.get(i) ?? state.firstPage)
        : [],
    [state, sizes],
  );
  const onSize = useCallback((index: number, { width, height }: PageSize) => {
    setSizes((known) => {
      const size = known.get(index);
      if (size?.width === width && size.height === height) return known;
      return new Map(known).set(index, { width, height });
    });
  }, []);

  if (state.status === "loading") return <PreviewSkeleton />;
  if (state.status === "failed") {
    return (
      <PreviewError
        error={state.error}
        onRetry={() => setAttempt((n) => n + 1)}
        download={download}
      />
    );
  }
  return (
    <ZoomViewport
      label={t("preview.label", { title })}
      pages={pages}
      rotation={rotation}
      showPageNumber
      renderPage={(index, scale) => (
        <PdfPageCanvas file={state.file} index={index} scale={scale} onSize={onSize} />
      )}
    />
  );
}
