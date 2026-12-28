/** What happens to files before any of them is sent. */

export interface UploadDetails {
  /** Only used for a single file. */
  title: string;
  created: string;
  correspondent: number | null;
  documentType: number | null;
  storagePath: number | null;
  tags: number[];
}

export const NO_DETAILS: UploadDetails = {
  title: "",
  created: "",
  correspondent: null,
  documentType: null,
  storagePath: null,
  tags: [],
};

export interface Rejection {
  name: string;
  reason: "tooLarge" | "empty";
}

/** The gateway counts in steps of 1024 too. */
export const megabytes = (mb: number) => mb * 1024 * 1024;

const isSame = (a: File, b: File) =>
  a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/** Add files to the ones chosen already, leaving out duplicates and what cannot be sent. */
export function addFiles(
  chosen: readonly File[],
  added: readonly File[],
  maxBytes: number,
): { files: File[]; rejected: Rejection[] } {
  const files = [...chosen];
  const rejected: Rejection[] = [];
  for (const file of added) {
    if (file.size > maxBytes) rejected.push({ name: file.name, reason: "tooLarge" });
    else if (file.size === 0) rejected.push({ name: file.name, reason: "empty" });
    else if (!files.some((known) => isSame(known, file))) files.push(file);
  }
  return { files, rejected };
}

/** The form fields of `POST /documents/upload`; what is not set is not sent. */
export function toFormData(file: File, details: UploadDetails): FormData {
  const form = new FormData();
  const title = details.title.trim();
  if (title) form.append("title", title);
  if (details.created) form.append("created", details.created);
  if (details.correspondent !== null) form.append("correspondent", String(details.correspondent));
  if (details.documentType !== null) form.append("document_type", String(details.documentType));
  if (details.storagePath !== null) form.append("storage_path", String(details.storagePath));
  for (const tag of details.tags) form.append("tags", String(tag));
  form.append("file", file, file.name);
  return form;
}

/** True for a drag from the file manager, not of text, a link or a grid column. */
export function carriesFiles(transfer: DataTransfer | null): boolean {
  return transfer !== null && Array.from(transfer.types).includes("Files");
}

/** The dropped files. A folder looks like a file too, but cannot be read as one. */
export function droppedFiles(transfer: DataTransfer | null): File[] {
  if (!transfer) return [];
  const items = Array.from(transfer.items ?? []).filter((item) => item.kind === "file");
  if (items.length === 0) return Array.from(transfer.files);
  return items.flatMap((item) => {
    if (item.webkitGetAsEntry?.()?.isDirectory) return [];
    return item.getAsFile() ?? [];
  });
}
