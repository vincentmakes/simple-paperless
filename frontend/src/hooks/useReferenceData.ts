import { createContext, useCallback, useContext, useLayoutEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import { categoricalColor } from "@/theme/tokens";
import type {
  DocumentRow,
  Permission,
  ReferenceItems,
  ReferenceKind,
  ReferenceLists,
  ReferenceMaps,
  TagInput,
} from "@/types";
import { useAuth } from "./useAuth";
import { useNotify } from "./useNotify";

export const REFERENCE_PATHS: Record<ReferenceKind, string> = {
  tags: "/tags",
  correspondents: "/correspondents",
  documentTypes: "/document-types",
  storagePaths: "/storage-paths",
};

export const REFERENCE_PERMISSION_OBJECT = {
  tags: "tag",
  correspondents: "correspondent",
  documentTypes: "documenttype",
  storagePaths: "storagepath",
} as const satisfies Record<ReferenceKind, string>;

/** Ids to know the names of, by kind. */
export type ReferenceIds = Partial<Record<ReferenceKind, Iterable<number>>>;

/**
 * - `known`: it is in the list
 * - `pending`: the list, or the look for this id, is still on its way
 * - `failed`: the list could not be loaded, so nothing can be said about it
 * - `missing`: the server was asked and does not list it for this user
 */
export type ReferenceStatus = "known" | "pending" | "failed" | "missing";

export interface ReferenceDataValue extends ReferenceLists {
  byId: ReferenceMaps;
  /** True until the first load settled. A refresh does not raise it again. */
  loading: boolean;
  /** Why the latest load of a list failed; what was loaded before stays. */
  error: Error | null;
  /**
   * Reload one list, or all, and the counts of documents. Never rejects: it resolves with why a list
   * could not be loaded, or `null`.
   */
  refresh: (kind?: ReferenceKind) => Promise<Error | null>;
  /** Reload all, unless that was done a moment ago. */
  refreshIfStale: () => void;
  statusOf: (kind: ReferenceKind, id: number) => ReferenceStatus;
  /**
   * These ids are in use. One that no list knows may be newer than the list, so
   * the list is loaded again, once per id. Components use `useLookUp`.
   */
  lookUp: (ids: ReferenceIds) => void;
}

export const ReferenceDataContext = createContext<ReferenceDataValue | null>(null);

export function useReferenceData(): ReferenceDataValue {
  const value = useContext(ReferenceDataContext);
  if (!value) throw new Error("useReferenceData needs a ReferenceDataProvider");
  return value;
}

/** Have the lists loaded again if they do not know one of these ids. Memoize `ids`. */
export function useLookUp(ids: ReferenceIds): void {
  const { lookUp } = useReferenceData();
  // Before the browser paints: an id must not be called hidden for a moment.
  useLayoutEffect(() => lookUp(ids), [lookUp, ids]);
}

type Referring = Pick<DocumentRow, "tags" | "correspondent" | "document_type" | "storage_path">;

/** `useLookUp` for all that these documents refer to. */
export function useLookUpDocuments(documents: readonly Referring[]): void {
  useLookUp(
    useMemo(() => {
      const of = (key: "correspondent" | "document_type" | "storage_path") =>
        new Set(documents.flatMap((document) => document[key] ?? []));
      return {
        tags: new Set(documents.flatMap((document) => document.tags)),
        correspondents: of("correspondent"),
        documentTypes: of("document_type"),
        storagePaths: of("storage_path"),
      };
    }, [documents]),
  );
}

/**
 * The name to show for an id: `null` when nothing is set, "Loading…" while it may
 * still turn up, "Unknown (#12)" for an id that is not in the list (deleted
 * meanwhile, or not visible to the user). A storage path that is not in the list is
 * "Not visible to you": deleting one clears it from its documents, so there is only
 * this reason, unless the list itself could not be loaded.
 */
export function useReferenceName(): (kind: ReferenceKind, id: number | null) => string | null {
  const { t } = useTranslation();
  const { byId, statusOf } = useReferenceData();
  return useCallback(
    (kind, id) => {
      if (id === null) return null;
      const name = byId[kind].get(id)?.name;
      if (name !== undefined) return name;
      const status = statusOf(kind, id);
      if (status === "pending") return t("common:states.loading");
      if (kind !== "storagePaths") return t("common:picker.unknown", { id });
      return status === "failed" ? t("common:picker.unknownName") : t("common:picker.notVisible");
    },
    [byId, statusOf, t],
  );
}

/**
 * Whether the user may create an entry of `kind` from its name alone, and the call
 * that does it. A storage path also needs its template, so it is made in Manage only.
 */
export function useCreateReference<K extends ReferenceKind>(kind: K) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const notify = useNotify();
  const { refresh, tags } = useReferenceData();
  const tagCount = tags.length;

  /** The new entry, already in the reference data; `null` when it failed. */
  const create = useCallback(
    async (name: string): Promise<ReferenceItems[K] | null> => {
      const body: TagInput =
        kind === "tags" ? { name, color: categoricalColor(tagCount) } : { name };
      try {
        const item = await api.post<ReferenceItems[K]>(REFERENCE_PATHS[kind], body);
        await refresh(kind);
        notify.success(t("common:picker.created", { name: item.name }));
        return item;
      } catch (err) {
        notify.apiError(err);
        return null;
      }
    },
    [kind, tagCount, refresh, notify, t],
  );

  const permission: Permission = `add_${REFERENCE_PERMISSION_OBJECT[kind]}`;
  return { canCreate: kind !== "storagePaths" && can(permission), create };
}
