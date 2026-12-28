import type { ReferenceKind } from "@/types";

/** The kinds in tab order, with the address of their tab and list. */
export const KINDS = [
  { kind: "tags", slug: "tags", filter: "tags_any" },
  { kind: "correspondents", slug: "correspondents", filter: "correspondents" },
  { kind: "documentTypes", slug: "document-types", filter: "document_types" },
  { kind: "storagePaths", slug: "storage-paths", filter: "storage_paths" },
] as const satisfies readonly { kind: ReferenceKind; slug: string; filter: string }[];

/** The document list, narrowed to a tag, correspondent or type, or to one or more storage paths. */
export function documentsWith(kind: ReferenceKind, ids: readonly number[]): string {
  const { filter } = KINDS.find((k) => k.kind === kind) as (typeof KINDS)[number];
  return `/documents?${filter}=${ids.join(",")}`;
}
