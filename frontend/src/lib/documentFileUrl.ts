import { fileUrl } from "@/api/client";
import type { DocumentRow } from "@/types";

export type FileOwner = Pick<DocumentRow, "id" | "file_version">;

/**
 * The address of a file of this document. The browser keeps files for a while, so a new file, after
 * the pages were turned for example, needs a new address. The version is in it and not `modified`, as
 * that changes with every edit, and each time an open preview would load its file again.
 */
export function documentFileUrl(
  { id, file_version }: FileOwner,
  file: "thumb" | "preview" | "download",
  { original = false } = {},
): string {
  const params = new URLSearchParams();
  if (original) params.set("original", "true");
  if (file_version !== null) params.set("v", String(file_version));
  const query = params.toString();
  return fileUrl(`/documents/${id}/${file}${query && `?${query}`}`);
}
