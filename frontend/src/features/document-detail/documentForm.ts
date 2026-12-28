import type { DocumentPatch, DocumentRow, FieldErrors } from "@/types";
import { parseDate } from "@/lib/dates";

/** What the form edits. The serial number is text while it is being typed. */
export interface DocumentValues {
  title: string;
  correspondent: number | null;
  document_type: number | null;
  storage_path: number | null;
  created: string;
  tags: number[];
  archive_serial_number: string;
}

export type DocumentField = keyof DocumentValues;

/** The codes of `detail:form.*` messages. */
export type FormProblem = "titleRequired" | "titleTooLong" | "createdRequired" | "asnInvalid";

/** Limits of Paperless-ngx itself. */
export const MAX_TITLE_LENGTH = 128;
const MAX_ASN = 4_294_967_295;

export function toValues(document: DocumentRow): DocumentValues {
  return {
    title: document.title,
    correspondent: document.correspondent,
    document_type: document.document_type,
    storage_path: document.storage_path,
    created: document.created,
    tags: document.tags,
    archive_serial_number: document.archive_serial_number?.toString() ?? "",
  };
}

const sameSet = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** The fields that differ from the stored document, ready to send. */
export function changedFields(document: DocumentRow, values: DocumentValues): DocumentPatch {
  const patch: DocumentPatch = {};
  const title = values.title.trim();
  if (title !== document.title.trim()) patch.title = title;
  if (values.correspondent !== document.correspondent) patch.correspondent = values.correspondent;
  if (values.document_type !== document.document_type) patch.document_type = values.document_type;
  if (values.storage_path !== document.storage_path) patch.storage_path = values.storage_path;
  if (values.created !== document.created) patch.created = values.created;
  // The order of tags means nothing.
  if (!sameSet(values.tags, document.tags)) patch.tags = values.tags;
  const typed = values.archive_serial_number.trim();
  const asn = typed === "" ? null : Number(typed);
  if (asn !== document.archive_serial_number) patch.archive_serial_number = asn;
  return patch;
}

/** What is wrong with the changed fields, before asking the server. */
export function validate(
  patch: DocumentPatch,
  values: DocumentValues,
): Partial<Record<DocumentField, FormProblem>> {
  const problems: Partial<Record<DocumentField, FormProblem>> = {};
  if (patch.title === "") problems.title = "titleRequired";
  else if (patch.title && patch.title.length > MAX_TITLE_LENGTH) problems.title = "titleTooLong";
  if (patch.created !== undefined && !parseDate(patch.created)) problems.created = "createdRequired";
  const asn = values.archive_serial_number.trim();
  if (asn !== "" && (!/^\d+$/.test(asn) || Number(asn) > MAX_ASN)) {
    problems.archive_serial_number = "asnInvalid";
  }
  return problems;
}

const FIELDS: readonly DocumentField[] = [
  "title",
  "correspondent",
  "document_type",
  "storage_path",
  "created",
  "tags",
  "archive_serial_number",
];

export interface ServerErrors {
  byField: Partial<Record<DocumentField, string>>;
  /** The refusal also names something the form does not show. */
  rest: boolean;
}

/** Sort the server's field messages onto the form's fields. */
export function serverErrors(fields: FieldErrors | undefined): ServerErrors {
  const byField: ServerErrors["byField"] = {};
  let rest = !fields;
  for (const [name, messages] of Object.entries(fields ?? {})) {
    const field = FIELDS.find((f) => f === name);
    if (field) byField[field] = sentence(messages.join(" "));
    else rest = true;
  }
  return { byField, rest };
}

/** Server messages come without a capital letter as often as with one. */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
