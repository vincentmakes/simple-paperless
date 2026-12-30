import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, isAbortError } from "@/api/client";
import type {
  DocumentCounts,
  ListResponse,
  ReferenceItems,
  ReferenceKind,
  ReferenceLists,
} from "@/types";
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

const COUNTS_KEY = {
  tags: "tags",
  correspondents: "correspondents",
  documentTypes: "document_types",
  storagePaths: "storage_paths",
} as const satisfies Record<ReferenceKind, keyof DocumentCounts>;

/** Changes that follow each other at once, as in clicking through the inbox, are one question. */
const COUNTS_DELAY_MS = 300;
const STALE_AFTER_MS = 30_000;

type Errors = Partial<Record<ReferenceKind, Error>>;
type Ids = Partial<Record<ReferenceKind, ReadonlySet<number>>>;

const indexById = <T extends { id: number }>(items: T[]): ReadonlyMap<number, T> =>
  new Map(items.map((item) => [item.id, item]));

/** The lists with these counts in place of the server's own. An item they do not name has no documents. */
function withCounts(lists: ReferenceLists, counts: DocumentCounts | null): ReferenceLists {
  if (!counts) return lists;
  const counted = <K extends ReferenceKind>(kind: K): ReferenceItems[K][] =>
    lists[kind].map((item) => ({ ...item, document_count: counts[COUNTS_KEY[kind]][item.id] ?? 0 }));
  return {
    tags: counted("tags"),
    correspondents: counted("correspondents"),
    documentTypes: counted("documentTypes"),
    storagePaths: counted("storagePaths"),
  };
}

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
 *
 * How many documents each of them has comes with a request of its own, and is loaded again after every
 * change to documents: the `document_count` of the lists includes old versions of documents, which the
 * list of documents never shows. It is what is shown only as long as there is nothing better.
 */
export default function ReferenceDataProvider({ children }: { children: ReactNode }) {
  const { can, sessionSignal } = useAuth();
  const [listed, setListed] = useState<ReferenceLists>({
    tags: [],
    correspondents: [],
    documentTypes: [],
    storagePaths: [],
  });
  const [counts, setCounts] = useState<DocumentCounts | null>(null);
  const lists = useMemo(() => withCounts(listed, counts), [listed, counts]);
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
          setListed((current) => ({ ...current, [kind]: results }));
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

  const { run: runCounts } = useLatestRequest();
  const countsTimer = useRef<number | undefined>(undefined);
  const loadCounts = useCallback(async () => {
    // This request knows of every change that one was to be sent for.
    window.clearTimeout(countsTimer.current);
    if (!can("view_document")) return;
    await runCounts(async ({ signal, isCurrent }) => {
      try {
        const loaded = await api.get<DocumentCounts>("/documents/counts", { signal });
        if (isCurrent()) setCounts(loaded);
      } catch {
        // Not worth a message: the numbers there are stay, and the next change or visit asks again.
      }
    });
  }, [can, runCounts]);
  useEffect(() => () => window.clearTimeout(countsTimer.current), []);
  const loadCountsSoon = () => {
    window.clearTimeout(countsTimer.current);
    countsTimer.current = window.setTimeout(() => {
      if (!sessionSignal.aborted) void loadCounts();
    }, COUNTS_DELAY_MS);
  };

  /** When all of it was asked for last. */
  const refreshedAt = useRef(0);
  const refresh = useCallback(
    async (kind?: ReferenceKind) => {
      if (!kind) refreshedAt.current = Date.now();
      // Not waited for: names are needed first, and these may take longer in a large archive.
      void loadCounts();
      const failures = await Promise.all((kind ? [kind] : KINDS).map(loadKind));
      return failures.find(Boolean) ?? null;
    },
    [loadKind, loadCounts],
  );
  const refreshIfStale = useCallback(() => {
    if (Date.now() - refreshedAt.current >= STALE_AFTER_MS) void refresh();
  }, [refresh]);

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
  useAppEvent("documentsChanged", loadCountsSoon);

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
      let asked = false;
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
        asked = true;
      }
      // Counts from before the item was there do not name it, and it would seem to have no documents.
      if (asked) void loadCounts();
    },
    [loading, mayView, byId, loadKind, loadCounts],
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
    () => ({ ...lists, byId, loading, error, refresh, refreshIfStale, statusOf, lookUp }),
    [lists, byId, loading, error, refresh, refreshIfStale, statusOf, lookUp],
  );
  return <ReferenceDataContext.Provider value={value}>{children}</ReferenceDataContext.Provider>;
}
