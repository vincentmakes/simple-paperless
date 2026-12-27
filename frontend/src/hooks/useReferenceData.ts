import { createContext, useCallback, useContext } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import { categoricalColor } from "@/theme/tokens";
import type {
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
};

export const REFERENCE_PERMISSION_OBJECT = {
  tags: "tag",
  correspondents: "correspondent",
  documentTypes: "documenttype",
} as const satisfies Record<ReferenceKind, string>;

export interface ReferenceDataValue extends ReferenceLists {
  byId: ReferenceMaps;
  /** True until the first load settled. A refresh does not raise it again. */
  loading: boolean;
  /** Why the latest load of a list failed; what was loaded before stays. */
  error: Error | null;
  /** Reload one list, or all. Resolves when done and never rejects. */
  refresh: (kind?: ReferenceKind) => Promise<void>;
}

export const ReferenceDataContext = createContext<ReferenceDataValue | null>(null);

export function useReferenceData(): ReferenceDataValue {
  const value = useContext(ReferenceDataContext);
  if (!value) throw new Error("useReferenceData needs a ReferenceDataProvider");
  return value;
}

/**
 * The name to show for an id: `null` when nothing is set, "Unknown (#12)" for
 * an id that is not in the list (deleted meanwhile, or not visible to the user).
 */
export function useReferenceName(): (kind: ReferenceKind, id: number | null) => string | null {
  const { t } = useTranslation();
  const { byId } = useReferenceData();
  return useCallback(
    (kind, id) => {
      if (id === null) return null;
      return byId[kind].get(id)?.name ?? t("common:picker.unknown", { id });
    },
    [byId, t],
  );
}

/** Whether the user may create an entry of `kind`, and the call that does it. */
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
  return { canCreate: can(permission), create };
}
