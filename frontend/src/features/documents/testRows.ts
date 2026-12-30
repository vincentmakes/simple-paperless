import { makeCorrespondent, makeDocumentType, makeStoragePath, makeTag } from "@/test/fixtures";
import type { DocumentPage, DocumentRow } from "@/types";

/** Rows and lists for this feature's tests. */
export const makeRow = (id: number, overrides: Partial<DocumentRow> = {}): DocumentRow => ({
  id,
  title: `Document ${id}`,
  correspondent: null,
  document_type: null,
  storage_path: null,
  tags: [],
  created: "2026-01-15",
  added: "2026-01-20T10:00:00Z",
  modified: "2026-01-20T10:00:00Z",
  archive_serial_number: null,
  original_file_name: `${id}.pdf`,
  archived_file_name: null,
  page_count: 1,
  mime_type: "application/pdf",
  file_version: null,
  owner: 3,
  user_can_change: true,
  ...overrides,
});

export const makePage = (results: DocumentRow[], overrides: Partial<DocumentPage> = {}): DocumentPage => ({
  count: results.length,
  page: 1,
  page_size: 500,
  has_next: false,
  results,
  ...overrides,
});

export const REFERENCE = {
  tags: [
    makeTag(2, "Bank"),
    makeTag(3, "Home"),
    makeTag(1, "Inbox", { is_inbox_tag: true, document_count: 6 }),
  ],
  correspondents: [makeCorrespondent(4, "Aqua Water"), makeCorrespondent(3, "Zenith")],
  documentTypes: [makeDocumentType(6, "Invoice")],
  storagePaths: [
    makeStoragePath(11, "Finance/Bank"),
    makeStoragePath(12, "Finance/Taxes", { document_count: 5 }),
    makeStoragePath(13, "Home", { document_count: 1 }),
    makeStoragePath(14, "Home/Contracts", { document_count: 2 }),
  ],
};
