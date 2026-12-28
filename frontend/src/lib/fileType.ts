import type { IconName } from "@/components/MaterialSymbol";

/** Which sentence of `detail:fileTypes.*` names a MIME type, or `null` for none. */
export type FileTypeName =
  | { kind: "pdf" | "text" | "office" | "email" }
  | { kind: "image"; format: string };

const OFFICE = /officedocument|opendocument|msword|ms-excel|ms-powerpoint|rtf/;

export function fileTypeName(mimeType: string | null): FileTypeName | null {
  if (!mimeType) return null;
  if (mimeType === "application/pdf") return { kind: "pdf" };
  if (mimeType === "message/rfc822") return { kind: "email" };
  if (OFFICE.test(mimeType)) return { kind: "office" };
  const [type, subtype = ""] = mimeType.split("/");
  if (type === "text") return { kind: "text" };
  if (type === "image" && subtype) {
    return { kind: "image", format: subtype === "svg+xml" ? "SVG" : subtype.toUpperCase() };
  }
  return null;
}

/** One picture for PDFs, one for images, and one for all the others. */
export function fileTypeIcon(mimeType: string | null): IconName {
  const kind = fileTypeName(mimeType)?.kind;
  if (kind === "pdf") return "picture_as_pdf";
  return kind === "image" ? "image" : "description";
}
