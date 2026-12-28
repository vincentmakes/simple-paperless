import type {
  Bootstrap,
  Correspondent,
  DocumentType,
  Permission,
  SavedView,
  StoragePath,
  Tag,
} from "@/types";

export const ALL_PERMISSIONS = (
  ["document", "tag", "correspondent", "documenttype", "storagepath", "savedview"] as const
).flatMap((object) =>
  (["view", "add", "change", "delete"] as const).map((a): Permission => `${a}_${object}`),
);
export const READ_ONLY = ALL_PERMISSIONS.filter((p) => p.startsWith("view_"));

export function makeBootstrap(overrides: Partial<Bootstrap> = {}): Bootstrap {
  return {
    version: "0.1.0",
    user: { id: 3, username: "alex", display_name: "Alex Doe", is_superuser: false },
    permissions: ALL_PERMISSIONS,
    paperless: {
      url: "https://paperless.example.com",
      host: "paperless.example.com",
      version: "2.20.0",
    },
    limits: { max_upload_mb: 100, max_documents: 10000 },
    ...overrides,
  };
}

export const makeTag = (id: number, name: string, overrides: Partial<Tag> = {}): Tag => ({
  id,
  name,
  color: "#a6cee3",
  text_color: "#000000",
  is_inbox_tag: false,
  document_count: 4,
  user_can_change: true,
  ...overrides,
});

export const makeCorrespondent = (id: number, name: string): Correspondent => ({
  id,
  name,
  document_count: 2,
  last_correspondence: null,
  user_can_change: true,
});

export const makeDocumentType = (id: number, name: string): DocumentType => ({
  id,
  name,
  document_count: 7,
  user_can_change: true,
});

export const makeStoragePath = (
  id: number,
  name: string,
  overrides: Partial<StoragePath> = {},
): StoragePath => ({
  id,
  name,
  path: "{{ created_year }}/{{ title }}",
  document_count: 3,
  user_can_change: true,
  ...overrides,
});

/** Owned by the user of `makeBootstrap`. */
export const makeSavedView = (
  id: number,
  name: string,
  overrides: Partial<SavedView> = {},
): SavedView => ({
  id,
  name,
  filters: {},
  ordering: "-created",
  unsupported: 0,
  owner: 3,
  user_can_change: true,
  ...overrides,
});
