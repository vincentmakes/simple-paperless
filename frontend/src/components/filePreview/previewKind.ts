import type { DocumentDetail } from "@/types";

/** What the preview route of a document can be shown as. */
export type PreviewKind = "pdf" | "image" | "none";

/** Raster types every browser draws. TIFF is not one of them. */
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"]);

const TYPE_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
};

type FileFacts = Pick<DocumentDetail, "mime_type" | "archived_file_name" | "original_file_name">;

/**
 * The gateway previews the archived file when there is one, and that is always
 * a PDF, whatever was uploaded. `mime_type` describes the original.
 */
export function previewKind(document: FileFacts): PreviewKind {
  if (document.archived_file_name) return "pdf";
  const extension = document.original_file_name?.split(".").pop()?.toLowerCase() ?? "";
  const type = document.mime_type ?? TYPE_BY_EXTENSION[extension] ?? "";
  if (type === "application/pdf") return "pdf";
  return IMAGE_TYPES.has(type) ? "image" : "none";
}
