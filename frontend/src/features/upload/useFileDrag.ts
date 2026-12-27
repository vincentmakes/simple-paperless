import { useEffect, useRef, useState } from "react";
import { carriesFiles, droppedFiles } from "./uploadFiles";

/** `dragover` keeps firing while files hover, even when they do not move. */
const GONE_AFTER_MS = 600;

/**
 * Files dragged anywhere over the window. Returns whether some are hovering
 * right now; `onDrop` receives them. Every other kind of drag is left alone.
 */
export function useFileDrag(onDrop: (files: File[]) => void): boolean {
  const [hovering, setHovering] = useState(false);
  const latest = useRef(onDrop);
  useEffect(() => {
    latest.current = onDrop;
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      clearTimeout(timer);
      setHovering(false);
    };
    const onDragOver = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer)) return;
      // Without this the browser opens the file in place of the app.
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setHovering(true);
      // A drag that ends outside the window sends no event at all.
      clearTimeout(timer);
      timer = setTimeout(end, GONE_AFTER_MS);
    };
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null && carriesFiles(event.dataTransfer)) end();
    };
    const onDropped = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer)) return;
      event.preventDefault();
      end();
      const files = droppedFiles(event.dataTransfer);
      if (files.length > 0) latest.current(files);
    };
    window.addEventListener("dragenter", onDragOver);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDropped);
    return () => {
      end();
      window.removeEventListener("dragenter", onDragOver);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDropped);
    };
  }, []);

  return hovering;
}
