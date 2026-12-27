import Box from "@mui/material/Box";
import Skeleton from "@mui/material/Skeleton";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isAbortError } from "@/api/client";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { PageSize } from "./pageLayout";
import { releaseCanvas, type PdfFile } from "./pdfjs";

interface Props {
  file: PdfFile;
  index: number;
  scale: number;
  /** The page's real size, once it is known. */
  onSize: (index: number, size: PageSize) => void;
}

/** While zooming, the drawing there is gets stretched; it is redrawn when the zoom rests. */
const REDRAW_AFTER_MS = 120;

/** One drawn page. Mounted only while near the view; unmounting frees its canvas. */
export default function PdfPageCanvas({ file, index, scale, onSize }: Props) {
  const { t } = useTranslation("detail");
  const holder = useRef<HTMLDivElement>(null);
  const drawn = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<"drawing" | "drawn" | "failed">("drawing");
  const [drawScale] = useDebouncedValue(scale, REDRAW_AFTER_MS);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const draw = async () => {
      try {
        const page = await file.page(index);
        if (signal.aborted) return;
        onSize(index, page);
        const canvas = await page.draw(drawScale, signal);
        canvas.style.cssText = "display: block; width: 100%; height: 100%";
        holder.current?.replaceChildren(canvas);
        if (drawn.current) releaseCanvas(drawn.current);
        drawn.current = canvas;
        setStatus("drawn");
      } catch (err) {
        // A blurred page is still better than none.
        if (!isAbortError(err) && !signal.aborted && !drawn.current) setStatus("failed");
      }
    };
    void draw();
    return () => controller.abort();
  }, [file, index, drawScale, onSize]);

  useEffect(
    () => () => {
      if (drawn.current) releaseCanvas(drawn.current);
      drawn.current = null;
    },
    [],
  );

  return (
    <>
      <Box
        ref={holder}
        role="img"
        aria-label={t("preview.pageLabel", { page: index + 1 })}
        aria-busy={status === "drawing"}
        sx={{ height: "100%" }}
      />
      {status === "drawing" && (
        <Skeleton variant="rectangular" sx={{ position: "absolute", inset: 0, height: "100%" }} />
      )}
      {status === "failed" && (
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            textAlign: "center",
            p: 2,
            bgcolor: "background.paper",
          }}
        >
          {t("preview.pageFailed", { page: index + 1 })}
        </Typography>
      )}
    </>
  );
}
