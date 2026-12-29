import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, isAbortError } from "@/api/client";
import type { ListResponse, ReferenceItems, ReferenceKind, ReferenceLists } from "@/types";
import { useAppEvent } from "./useAppEvent";
import { useAuth } from "./useAuth";
import { useLatestRequest, type LatestRequest } from "./useLatestRequest";
import {
  REFERENCE_PATHS,
  REFERENCE_PERMISSION_OBJECT,
  ReferenceDataContext,
  type ReferenceDataValue,
  type ReferenceIds,
  type ReferenceStatus,
} from "./useReferenceData";

const KINDS: readonly ReferenceKind[] = ["tags", "correspondents", "documentTypes", "storagePaths"];

type Errors = Partial<Record<ReferenceKind, Error>>;
type Ids = Partial<Record<ReferenceKind, ReadonlySet<number>>>;

const indexById = <T extends { id: number }>(items: T[]): ReadonlyMap<number, T> =>
  new Map(items.map((item) => [item.id, item]));

/** The lists are loaded independently: a newer request replaces the one for the same list only. */
function useRequestPerKind(): Record<ReferenceKind, LatestRequest> {
  const tags = useLatestRequest();
  const correspondents = useLatestRequest();
  const documentTypes = useLatestRequest();
  const storagePaths = useLatestRequest();
  return useMemo(
    () => ({ tags, correspondents, documentTypes, storagePaths }),
    [tags, correspondents, documentTypes, storagePaths],
  );
}

/**
 * Tags, correspondents, document types and storage paths. Loaded at sign-in, on
 * request, and when a document refers to one that is not in its list.
 */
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
  /** Ids a list is being loaded again for. */
  const [pending, setPending] = useState<Ids>({});
  /** Ids a list was loaded again for. Never a second time: a hidden one stays hidden. */
  const tried = useRef<Record<ReferenceKind, Set<number>>>({
    tags: new Set(),
    correspondents: new Set(),
    documentTypes: new Set(),
    storagePaths: new Set(),
  });
  const requests = useRequestPerKind();

  const mayView = useCallback(
    (kind: ReferenceKind) => can(`view_${REFERENCE_PERMISSION_OBJECT[kind]}`),
    [can],
  );

  const loadKind = useCallback(
    async (kind: ReferenceKind) => {
      // A list the user may not see stays empty; asking would only be refused.
      if (!mayView(kind)) return null;
      let error: Error | undefined;
      await requests[kind].run(async ({ signal, isCurrent }) => {
        try {
          const { results } = await api.get<ListResponse<ReferenceItems[ReferenceKind]>>(
            REFERENCE_PATHS[kind],
            { signal },
          );
          if (!isCurrent()) return;
          setLists((current) => ({ ...current, [kind]: results }));
        } catch (err) {
          if (!isCurrent() || isAbortError(err)) return;
          error = err as Error;
        }
        setErrors((current) => ({ ...current, [kind]: error }));
        // An id noticed later has started a newer request: this one answers for all.
        setPending((current) => (current[kind] ? { ...current, [kind]: undefined } : current));
      });
      // Of a run that a newer one replaced, nothing is known: that one answers.
      return error ?? null;
    },
    [mayView, requests],
  );

  const refresh = useCallback(
    async (kind?: ReferenceKind) => {
      const failures = await Promise.all((kind ? [kind] : KINDS).map(loadKind));
      return failures.find(Boolean) ?? null;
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

  const lookUp = useCallback(
    (ids: ReferenceIds) => {
      // What is unknown now may be in the lists that are on their way.
      if (loading) return;
      for (const kind of KINDS) {
        if (!mayView(kind)) continue;
        const fresh = [...(ids[kind] ?? [])].filter(
          (id) => !byId[kind].has(id) && !tried.current[kind].has(id),
        );
        if (fresh.length === 0) continue;
        for (const id of fresh) tried.current[kind].add(id);
        setPending((current) => ({
          ...current,
          [kind]: new Set([...(current[kind] ?? []), ...fresh]),
        }));
        void loadKind(kind);
      }
    },
    [loading, mayView, byId, loadKind],
  );

  const statusOf = useCallback(
    (kind: ReferenceKind, id: number): ReferenceStatus => {
      if (byId[kind].has(id)) return "known";
      if (loading || pending[kind]?.has(id)) return "pending";
      return errors[kind] ? "failed" : "missing";
    },
    [byId, loading, pending, errors],
  );

  const error = KINDS.map((kind) => errors[kind]).find(Boolean) ?? null;

  const value = useMemo<ReferenceDataValue>(
    () => ({ ...lists, byId, loading, error, refresh, statusOf, lookUp }),
    [lists, byId, loading, error, refresh, statusOf, lookUp],
  );
  return <ReferenceDataContext.Provider value={value}>{children}</ReferenceDataContext.Provider>;
}
