/** Shapes of the gateway API (`/api/v1`). Every shared interface lives here. */

// ── Session ──────────────────────────────────────────────────────────────

export type PermissionAction = "view" | "add" | "change" | "delete";
export type PermissionObject = "document" | "tag" | "correspondent" | "documenttype" | "storagepath" | "savedview";
export type Permission = `${PermissionAction}_${PermissionObject}`;

export interface SessionUser {
  id: number;
  username: string;
  display_name: string;
  is_superuser: boolean;
}

export interface PaperlessServer {
  /** Base URL for "Open in Paperless" links. */
  url: string;
  host: string;
  version: string | null;
}

/** `/health`, which needs no session. */
export interface Health {
  status: string;
  version: string;
}

export interface Bootstrap {
  version: string;
  user: SessionUser;
  permissions: Permission[];
  paperless: PaperlessServer;
  limits: { max_upload_mb: number; max_documents: number };
  /** The name of the tag that asks an AI tool to analyse a document again. Empty: there is none. */
  rescan_tag: string;
  /** The saved view the app opens with; `null`: none. It is not checked, so that view may be gone. */
  default_view: number | null;
}

export type LoginRequest =
  | { username: string; password: string; code?: string }
  | { token: string };

/** `/auth/sso`, which needs no session. `null`: there is no single sign-on to offer. */
export interface SsoInfo {
  provider: { name: string } | null;
}

/** Where the browser has to go to sign in: an address of the identity provider. */
export interface SsoStart {
  url: string;
}

// ── Errors ───────────────────────────────────────────────────────────────

/** The gateway's codes; `lib/apiErrorMessage.test.ts` compares them with its documentation. */
export const GATEWAY_ERROR_CODES = [
  "validation_error",
  "not_authenticated",
  "invalid_credentials",
  "mfa_required",
  "csrf_failed",
  "permission_denied",
  "not_found",
  "method_not_allowed",
  "file_too_large",
  "invalid_request",
  "rate_limited",
  "internal_error",
  "paperless_unreachable",
  "paperless_error",
  "paperless_too_old",
  "sso_unavailable",
] as const;

export type ApiErrorCode =
  | (typeof GATEWAY_ERROR_CODES)[number]
  /** Client side: the gateway itself did not answer. */
  | "network_error"
  /** Client side: an error response without the gateway's error body. */
  | "http_error"
  /** Client side: a sign-on in front of the app answered in the gateway's place. */
  | "sign_on_required";

export type FieldErrors = Record<string, string[]>;

// ── Documents ────────────────────────────────────────────────────────────

export interface DocumentRow {
  id: number;
  title: string;
  correspondent: number | null;
  document_type: number | null;
  /** May be a path that is not in the list, because this user may not see it. */
  storage_path: number | null;
  tags: number[];
  /** `YYYY-MM-DD` */
  created: string;
  /** ISO 8601 with offset */
  added: string;
  /** ISO 8601 with offset */
  modified: string;
  archive_serial_number: number | null;
  original_file_name: string | null;
  /** Set when Paperless-ngx keeps a PDF beside the original. */
  archived_file_name: string | null;
  page_count: number | null;
  mime_type: string | null;
  /** Changes with the file and with nothing else. `null`: the server does not say. */
  file_version: number | null;
  owner: number | null;
  user_can_change: boolean;
}

export interface DocumentNote {
  id: number;
  note: string;
  created: string;
  user: string | null;
}

export interface DocumentDetail extends DocumentRow {
  content: string;
  notes: DocumentNote[];
}

export interface DocumentPage {
  count: number;
  page: number;
  page_size: number;
  has_next: boolean;
  results: DocumentRow[];
}

export type DocumentOrderingField =
  | "created"
  | "added"
  | "modified"
  | "title"
  | "archive_serial_number"
  | "correspondent__name"
  | "document_type__name"
  | "page_count";
export type DocumentOrdering = DocumentOrderingField | `-${DocumentOrderingField}`;

/** Query parameters of `GET /documents`; id lists are sent comma-separated. */
export interface DocumentQuery {
  page?: number;
  page_size?: number;
  ordering?: DocumentOrdering;
  query?: string;
  tags_all?: number[];
  tags_any?: number[];
  tags_none?: number[];
  untagged?: boolean;
  correspondents?: number[];
  document_types?: number[];
  no_correspondent?: boolean;
  no_document_type?: boolean;
  storage_paths?: number[];
  storage_paths_none?: number[];
  no_storage_path?: boolean;
  created_from?: string;
  created_to?: string;
  added_from?: string;
  added_to?: string;
  inbox?: boolean;
}

export interface DocumentPatch {
  title?: string;
  correspondent?: number | null;
  document_type?: number | null;
  storage_path?: number | null;
  tags?: number[];
  created?: string;
  archive_serial_number?: number | null;
  /** Paperless-ngx takes the inbox tags off by itself, except those that `tags` adds. */
  remove_inbox_tags?: true;
}

export type BulkEditRequest = { documents: number[] } & (
  | { action: "modify_tags"; add_tags: number[]; remove_tags: number[] }
  | { action: "set_correspondent"; correspondent: number | null }
  | { action: "set_document_type"; document_type: number | null }
  | { action: "set_storage_path"; storage_path: number | null }
  | { action: "delete" }
);

export interface BulkEditAccepted {
  /** Set when Paperless-ngx queued the change: it is applied when this task succeeds. */
  task_id: string | null;
}

// ── Saved views ──────────────────────────────────────────────────────────

/** The filters of a view, under the names of `DocumentQuery`. Only what is set is there. */
export type ViewFilters = Omit<DocumentQuery, "page" | "page_size" | "ordering" | "storage_paths_none">;

/**
 * How the list looks with a saved view, kept in this user's settings in Paperless-ngx. The gateway
 * does not know the names of columns and groupings: they have to be checked before use.
 */
export interface ViewDisplay {
  /** `null`: not grouped. */
  group_by: string | null;
  storage_path_folders: boolean;
  nested_tags: boolean;
  column_order: string[];
  hidden_columns: string[];
}

/** Kept in Paperless-ngx, and the same in its own web interface. */
export interface SavedView {
  id: number;
  name: string;
  filters: ViewFilters;
  /** `null`: the server's default order, or one that is not offered here. */
  ordering: DocumentOrdering | null;
  /** Rules of the view that no filter here stands for. The gateway keeps them. */
  unsupported: number;
  /** `null`: nobody's, or not known. */
  owner: number | null;
  user_can_change: boolean;
  /** What can be read of it. Only the list has it, and only for a view with a stored one. */
  display?: Partial<ViewDisplay>;
  /** The one the app opens with. Only the list says so, and says nothing about the others. */
  is_default?: true;
}

/** The answer to `PUT /saved-views/default`, and what is sent. `null`: none. */
export interface DefaultView {
  view: number | null;
}

export interface SavedViewInput {
  name: string;
  filters: ViewFilters;
  ordering: DocumentOrdering;
}

// ── Upload ───────────────────────────────────────────────────────────────

export interface UploadAccepted {
  task_id: string;
}

export type UploadTaskStatus = "pending" | "started" | "success" | "failure";

export interface UploadTask {
  task_id: string;
  status: UploadTaskStatus;
  message: string | null;
  document_id: number | null;
  file_name: string | null;
}

// ── Reference data ───────────────────────────────────────────────────────

export interface Tag {
  id: number;
  name: string;
  /** `#rrggbb` */
  color: string;
  text_color: string;
  is_inbox_tag: boolean;
  /** Can be the id of a tag missing from the list, when the user may not see that one. */
  parent: number | null;
  document_count: number;
  user_can_change: boolean;
}

export interface Correspondent {
  id: number;
  name: string;
  document_count: number;
  last_correspondence: string | null;
  user_can_change: boolean;
}

export interface DocumentType {
  id: number;
  name: string;
  document_count: number;
  user_can_change: boolean;
}

export interface StoragePath {
  id: number;
  name: string;
  /** The template the location of the file is made from, as the server stored it. */
  path: string;
  document_count: number;
  user_can_change: boolean;
}

export interface StoragePathInput {
  name: string;
  path: string;
}

export interface TagInput {
  name: string;
  color?: string;
  is_inbox_tag?: boolean;
  /** `null` takes the tag out of its parent. */
  parent?: number | null;
}

export interface ListResponse<T> {
  results: T[];
}

export interface ReferenceItems {
  tags: Tag;
  correspondents: Correspondent;
  documentTypes: DocumentType;
  storagePaths: StoragePath;
}
export type ReferenceKind = keyof ReferenceItems;

/**
 * How many documents each item has, by its id: every item of the server, 0 included. Unlike
 * `document_count` of the lists, it leaves out old versions of documents.
 */
export interface DocumentCounts {
  tags: Record<number, number>;
  correspondents: Record<number, number>;
  document_types: Record<number, number>;
  storage_paths: Record<number, number>;
}
export type ReferenceLists = { [K in ReferenceKind]: ReferenceItems[K][] };
export type ReferenceMaps = { [K in ReferenceKind]: ReadonlyMap<number, ReferenceItems[K]> };
