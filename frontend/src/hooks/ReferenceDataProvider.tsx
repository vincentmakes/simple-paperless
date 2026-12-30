import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, isAbortError } from "@/api/client";
import type {
  ListResponse,
  ReferenceItems,
  ReferenceKind,
  ReferenceLists,
  ReferenceMaps,
} from "@/types";
import { keepUnchanged, readCounts, withCounts, type Counts } from "./documentCounts";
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

/** Changes that follow each other at once, as in clicking through the inbox, are one question. */
const COUNTS_DELAY_MS = 300;
const STALE_AFTER_MS = 30_000;
/** So long the first lists wait for the counts. In a large archive these can take longer. */
export const MAX_WAIT_FOR_COUNTS_MS = 2000;

const NO_LISTS: ReferenceLists = { tags: [], correspondents: [], documentTypes: [], storagePaths: [] };

type Errors = Partial<Record<ReferenceKind, Error>>;
type Ids = Partial<Record<ReferenceKind, ReadonlySet<number>>>;

/** One list as it is shown. Each by itself: news of one is no reason to do anything about the others. */
function useCounted<T extends ReferenceItems[ReferenceKind]>(
  list: T[],
  counts: ReadonlyMap<number, number> | undefined,
): { items: T[]; byId: ReadonlyMap<number, T> } {
  const items = useMemo(() => withCounts(list, counts), [list, counts]);
  return useMemo(() => ({ items, byId: new Map(items.map((item) => [item.id, item])) }), [items]);
}

/** What one load of a list came to: the items, an error, or neither when a newer load replaced it. */
interface Loaded {
  items: ReferenceItems[ReferenceKind][] | null;
  error: Error | null;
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
 * list of documents never shows. It is what is shown only as long as there is nothing better. For the
 * same reason the first lists are held back until the counts are there, or for `MAX_WAIT_FOR_COUNTS_MS`:
 * an empty inbox would say 5 for a moment at every start.
 */
export default function ReferenceDataProvider({ children }: { children: ReactNode }) {
  const { can, sessionSignal } = useAuth();
  const [listed, setListed] = useState(NO_LISTS);
  const [counts, setCounts] = useState<Counts | null>(null);
  /** The same counts, for what runs between two renders. */
  const latestCounts = useRef<Counts | null>(null);
  /** The first lists wait for the first counts. Never true again after that. */
  const [held, setHeld] = useState(() => can("view_document"));
  const shown = held ? NO_LISTS : listed;
  const tags = useCounted(shown.tags, counts?.tags);
  const correspondents = useCounted(shown.correspondents, counts?.correspondents);
  const documentTypes = useCounted(shown.documentTypes, counts?.documentTypes);
  const storagePaths = useCounted(shown.storagePaths, counts?.storagePaths);
  const lists = useMemo<ReferenceLists>(
    () => ({
      tags: tags.items,
      correspondents: correspondents.items,
      documentTypes: documentTypes.items,
      storagePaths: storagePaths.items,
    }),
    [tags, correspondents, documentTypes, storagePaths],
  );
  const byId = useMemo<ReferenceMaps>(
    () => ({
      tags: tags.byId,
      correspondents: correspondents.byId,
      documentTypes: documentTypes.byId,
      storagePaths: storagePaths.byId,
    }),
    [tags, correspondents, documentTypes, storagePaths],
  );
  const [errors, setErrors] = useState<Errors>({});
  const [listsLoading, setListsLoading] = useState(true);
  const loading = listsLoading || held;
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
    async (kind: ReferenceKind): Promise<Loaded> => {
      const loaded: Loaded = { items: null, error: null };
      // A list the user may not see stays empty; asking would only be refused.
      if (!mayView(kind)) return loaded;
      await requests[kind].run(async ({ signal, isCurrent }) => {
        try {
          const { results } = await api.get<ListResponse<ReferenceItems[ReferenceKind]>>(
            REFERENCE_PATHS[kind],
            { signal },
          );
          if (!isCurrent()) return;
          loaded.items = results;
          setListed((current) => ({ ...current, [kind]: results }));
        } catch (err) {
          if (!isCurrent() || isAbortError(err)) return;
          loaded.error = err as Error;
        }
        setErrors((current) => ({ ...current, [kind]: loaded.error ?? undefined }));
        // An id noticed later has started a newer request: this one answers for all.
        setPending((current) => (current[kind] ? { ...current, [kind]: undefined } : current));
      });
      // Of a run that a newer one replaced, nothing is known: that one answers.
      return loaded;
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
        const answer = readCounts(await api.get<unknown>("/documents/counts", { signal }));
        if (!isCurrent()) return;
        latestCounts.current = keepUnchanged(latestCounts.current, answer);
        setCounts(latestCounts.current);
      } catch {
        // Not worth a message: the numbers there are stay, and the next change or visit asks again.
      }
      if (isCurrent()) setHeld(false);
    });
  }, [can, runCounts]);
  useEffect(() => () => window.clearTimeout(countsTimer.current), []);
  const loadCountsSoon = useCallback(() => {
    window.clearTimeout(countsTimer.current);
    countsTimer.current = window.setTimeout(() => {
      if (!sessionSignal.aborted) void loadCounts();
    }, COUNTS_DELAY_MS);
  }, [loadCounts, sessionSignal]);

  const waiting = held && !listsLoading;
  useEffect(() => {
    if (!waiting || sessionSignal.aborted) return;
    const timer = window.setTimeout(() => setHeld(false), MAX_WAIT_FOR_COUNTS_MS);
    const stop = () => window.clearTimeout(timer);
    sessionSignal.addEventListener("abort", stop);
    return () => {
      stop();
      sessionSignal.removeEventListener("abort", stop);
    };
  }, [waiting, sessionSignal]);

  /** When all of it was asked for last. */
  const refreshedAt = useRef(0);
  const refresh = useCallback(
    async (kind?: ReferenceKind) => {
      if (!kind) refreshedAt.current = Date.now();
      // Whoever asked is not kept waiting for these: they may take longer in a large archive.
      void loadCounts();
      const loads = await Promise.all((kind ? [kind] : KINDS).map(loadKind));
      return loads.find(({ error }) => error)?.error ?? null;
    },
    [loadKind, loadCounts],
  );
  const refreshIfStale = useCallback(() => {
    if (Date.now() - refreshedAt.current >= STALE_AFTER_MS) void refresh();
  }, [refresh]);

  useEffect(() => {
    let mounted = true;
    void refresh().then(() => {
      if (mounted) setListsLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [refresh]);

  useAppEvent("referenceDataChanged", ({ kind }) => void refresh(kind));
  useAppEvent("documentsChanged", loadCountsSoon);

  const lookUpAgain = useCallback(
    async (kind: ReferenceKind) => {
      const { items } = await loadKind(kind);
      // For an item from after the counts. An id that stays hidden is none: the server would go through
      // all documents for nothing. Without any counts, those on their way are not to be sent for again.
      const known = latestCounts.current?.[kind];
      if (known && items?.some(({ id }) => !known.has(id))) loadCountsSoon();
    },
    [loadKind, loadCountsSoon],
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
        void lookUpAgain(kind);
      }
    },
    [loading, mayView, byId, lookUpAgain],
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
