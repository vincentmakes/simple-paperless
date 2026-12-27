import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, isAbortError } from "@/api/client";
import type { ListResponse, ReferenceItems, ReferenceKind, ReferenceLists } from "@/types";
import { useAppEvent } from "./useAppEvent";
import { useAuth } from "./useAuth";
import {
  REFERENCE_PATHS,
  REFERENCE_PERMISSION_OBJECT,
  ReferenceDataContext,
  type ReferenceDataValue,
} from "./useReferenceData";

const KINDS: readonly ReferenceKind[] = ["tags", "correspondents", "documentTypes", "storagePaths"];

type Errors = Partial<Record<ReferenceKind, Error>>;

const indexById = <T extends { id: number }>(items: T[]): ReadonlyMap<number, T> =>
  new Map(items.map((item) => [item.id, item]));

/** Tags, correspondents, document types and storage paths, loaded once per sign-in. */
export default function ReferenceDataProvider({ children }: { children: ReactNode }) {
  const { can } = useAuth();
  const [lists, setLists] = useState<ReferenceLists>({
    tags: [],
    correspondents: [],
    documentTypes: [],
    storagePaths: [],
  });
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(true);
  const generation = useRef<Record<ReferenceKind, number>>({
    tags: 0,
    correspondents: 0,
    documentTypes: 0,
    storagePaths: 0,
  });

  const loadKind = useCallback(
    async (kind: ReferenceKind) => {
      // A list the user may not see stays empty; asking would only be refused.
      if (!can(`view_${REFERENCE_PERMISSION_OBJECT[kind]}`)) return;
      const mine = ++generation.current[kind];
      const isCurrent = () => mine === generation.current[kind];
      try {
        const { results } = await api.get<ListResponse<ReferenceItems[ReferenceKind]>>(
          REFERENCE_PATHS[kind],
        );
        if (!isCurrent()) return;
        setLists((current) => ({ ...current, [kind]: results }));
        setErrors((current) => ({ ...current, [kind]: undefined }));
      } catch (err) {
        if (!isCurrent() || isAbortError(err)) return;
        setErrors((current) => ({ ...current, [kind]: err as Error }));
      }
    },
    [can],
  );

  const refresh = useCallback(
    async (kind?: ReferenceKind) => {
      await Promise.all((kind ? [kind] : KINDS).map(loadKind));
    },
    [loadKind],
  );

  useEffect(() => {
    let mounted = true;
    void refresh().then(() => {
      if (mounted) setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [refresh]);

  useAppEvent("referenceDataChanged", ({ kind }) => void refresh(kind));

  const byId = useMemo(
    () => ({
      tags: indexById(lists.tags),
      correspondents: indexById(lists.correspondents),
      documentTypes: indexById(lists.documentTypes),
      storagePaths: indexById(lists.storagePaths),
    }),
    [lists],
  );
  const error = KINDS.map((kind) => errors[kind]).find(Boolean) ?? null;

  const value = useMemo<ReferenceDataValue>(
    () => ({ ...lists, byId, loading, error, refresh }),
    [lists, byId, loading, error, refresh],
  );
  return <ReferenceDataContext.Provider value={value}>{children}</ReferenceDataContext.Provider>;
}
