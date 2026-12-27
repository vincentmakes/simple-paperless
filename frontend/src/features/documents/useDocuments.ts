import { useCallback, useEffect, useReducer, useRef } from "react";
import { api, ApiError, isAbortError } from "@/api/client";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import type { DocumentDetail, DocumentPage, DocumentRow } from "@/types";

export const PAGE_SIZE = 500;
/** More changed documents than this are cheaper to reload with the list. */
export const MAX_SINGLE_FETCHES = 20;

/**
 * - `loading`: the first page is on its way; `rows` are those of the filters before
 * - `appending`: some pages are in `rows`, more are coming
 * - `refreshing`: `rows` are complete and being checked for changes
 * - `idle`: nothing is running, with or without an error
 */
export type LoadPhase = "loading" | "appending" | "refreshing" | "idle";

interface State {
  rows: DocumentRow[];
  /** How many documents match on the server; `null` until it said so. */
  total: number | null;
  phase: LoadPhase;
  error: Error | null;
  /** The server has more documents than the grid takes. */
  capped: boolean;
  /** The filters `rows` belong to; `null` until the first answer. */
  loadedFor: string | null;
  /** The page to go on with after an error; 1 is a fresh start. */
  nextPage: number;
  /**
   * What `patch` did since the running load or refresh started: the new row, or
   * `null` for one taken away. Its pages may have been put together on the
   * server before that change, so each result has the changes applied again.
   * That is simpler than fetching those rows once more before a replace, and
   * leaves no gap in which another change could be missed.
   */
  changes: ReadonlyMap<number, DocumentRow | null>;
}

const INITIAL: State = {
  rows: [],
  total: null,
  phase: "loading",
  error: null,
  capped: false,
  loadedFor: null,
  nextPage: 1,
  changes: new Map(),
};

type Action =
  | { type: "start"; phase: LoadPhase }
  | { type: "page"; params: string; page: DocumentPage; max: number }
  | { type: "replace"; params: string; rows: DocumentRow[]; total: number; capped: boolean }
  | { type: "failed"; error: Error }
  | { type: "patch"; changed: DocumentRow[]; removed: number[] };

function appendNew(rows: DocumentRow[], more: DocumentRow[], max: number): DocumentRow[] {
  // A document added meanwhile shifts the pages: the same one can come twice.
  const known = new Set(rows.map((row) => row.id));
  return [...rows, ...more.filter((row) => !known.has(row.id))].slice(0, max);
}

function patchRows(state: State, changed: DocumentRow[], removed: number[]): State {
  const byId = new Map(changed.map((row) => [row.id, row]));
  const gone = new Set(removed);
  const kept = state.rows.flatMap((row) => {
    if (gone.has(row.id)) return [];
    const next = byId.get(row.id);
    byId.delete(row.id);
    return next ?? row;
  });
  const rows = [...byId.values(), ...kept];
  const total = state.total === null ? null : state.total + rows.length - state.rows.length;
  return { ...state, rows, total };
}

/** Fetched rows with the changes on top that they may not know of yet. */
function withChanges(state: State): State {
  const changes = [...state.changes];
  return patchRows(
    state,
    changes.flatMap(([, row]) => row ?? []),
    changes.flatMap(([id, row]) => (row ? [] : id)),
  );
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "start":
      // Every page is asked for after this, and knows of all changes so far.
      return { ...state, phase: action.phase, error: null, changes: INITIAL.changes };
    case "page": {
      const { page, params, max } = action;
      const rows = appendNew(page.page === 1 ? [] : state.rows, page.results, max);
      const more = page.has_next && rows.length < max;
      return withChanges({
        ...state,
        rows,
        total: page.count,
        phase: more ? "appending" : "idle",
        error: null,
        capped: !more && page.count > rows.length && rows.length >= max,
        loadedFor: params,
        nextPage: page.page + 1,
      });
    }
    case "replace": {
      const { rows, total, capped, params } = action;
      const { changes } = state;
      return withChanges({ ...INITIAL, rows, total, capped, phase: "idle", loadedFor: params, changes });
    }
    case "failed": {
      // A refresh that failed left no page half done: start over.
      const nextPage = state.phase === "refreshing" ? 1 : state.nextPage;
      return { ...state, phase: "idle", error: action.error, nextPage };
    }
    case "patch": {
      const changes = new Map(state.changes);
      for (const row of action.changed) changes.set(row.id, row);
      for (const id of action.removed) changes.set(id, null);
      return { ...patchRows(state, action.changed, action.removed), changes };
    }
  }
}

/** Only what a list row holds: a document's text would pile up in memory. */
function toRow(detail: DocumentDetail): DocumentRow {
  const { content: _c, notes: _n, archived_file_name: _a, owner: _o, ...row } = detail;
  return row;
}

export interface DocumentsLoader extends Omit<State, "nextPage" | "loadedFor" | "changes"> {
  /** `rows` still belong to other filters than the current ones. */
  stale: boolean;
  /** Changes with every new result, but not with a refresh of the same one. */
  resultKey: string | null;
  /** Go on after an error, where it stopped. */
  retry: () => void;
  /** Load everything again without taking the rows off the screen. */
  refresh: () => void;
  /** These documents changed: fetch just them, or everything when they are many. */
  refreshRows: (ids: readonly number[]) => void;
  /** These documents are gone: take them off without asking the server. */
  removeRows: (ids: readonly number[]) => void;
}

/**
 * All documents matching `params` (a query string without paging), page by
 * page. The first page is there at once and the rest follows. `belongs` says
 * whether a changed document still matches; `null` means only the server knows.
 */
export function useDocuments(
  params: string,
  maxDocuments: number,
  belongs: (row: DocumentRow) => boolean | null,
): DocumentsLoader {
  const [state, dispatch] = useReducer(reducer, INITIAL);
  const { run } = useLatestRequest();
  const latest = useRef({ state, belongs });
  useEffect(() => {
    latest.current = { state, belongs };
  });

  const fetchPage = useCallback(
    (page: number, signal: AbortSignal) =>
      api.get<DocumentPage>(
        `/documents?${params ? `${params}&` : ""}page=${page}&page_size=${PAGE_SIZE}`,
        { signal },
      ),
    [params],
  );

  const load = useCallback(
    (firstPage: number) =>
      void run(async ({ signal, isCurrent }) => {
        dispatch({ type: "start", phase: firstPage === 1 ? "loading" : "appending" });
        try {
          let loaded = (firstPage - 1) * PAGE_SIZE;
          for (let page = firstPage; ; page += 1) {
            const answer = await fetchPage(page, signal);
            if (!isCurrent()) return;
            dispatch({ type: "page", params, page: answer, max: maxDocuments });
            loaded += answer.results.length;
            if (!answer.has_next || loaded >= maxDocuments) return;
          }
        } catch (err) {
          if (isCurrent() && !isAbortError(err)) dispatch({ type: "failed", error: err as Error });
        }
      }),
    [run, fetchPage, params, maxDocuments],
  );

  const refresh = useCallback(() => {
    const { loadedFor, phase, error } = latest.current.state;
    // Nothing complete to keep on screen: this is an ordinary load.
    if (loadedFor !== params || phase === "appending" || error) {
      load(1);
      return;
    }
    void run(async ({ signal, isCurrent }) => {
      dispatch({ type: "start", phase: "refreshing" });
      try {
        let rows: DocumentRow[] = [];
        for (let page = 1; ; page += 1) {
          const answer = await fetchPage(page, signal);
          if (!isCurrent()) return;
          rows = appendNew(rows, answer.results, maxDocuments);
          if (!answer.has_next || rows.length >= maxDocuments) {
            const capped = answer.count > rows.length && rows.length >= maxDocuments;
            dispatch({ type: "replace", params, rows, total: answer.count, capped });
            return;
          }
        }
      } catch (err) {
        if (isCurrent() && !isAbortError(err)) dispatch({ type: "failed", error: err as Error });
      }
    });
  }, [run, load, fetchPage, params, maxDocuments]);

  useEffect(() => load(1), [load]);

  // Single documents: several edits may overlap, and the last one asked wins.
  const versions = useRef(new Map<number, number>());
  const singles = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    singles.current = controller;
    return () => controller.abort();
  }, [params]);

  const refreshRows = useCallback(
    (ids: readonly number[]) => {
      if (ids.length > MAX_SINGLE_FETCHES) {
        refresh();
        return;
      }
      const { signal } = singles.current;
      const fetchOne = async (id: number) => {
        const version = (versions.current.get(id) ?? 0) + 1;
        versions.current.set(id, version);
        const row = await api
          .get<DocumentDetail>(`/documents/${id}`, { signal })
          .then(toRow)
          .catch((err: unknown) => {
            if (err instanceof ApiError && err.status === 404) return null;
            throw err;
          });
        return versions.current.get(id) === version ? { id, row } : undefined;
      };
      Promise.all(ids.map(fetchOne))
        .then((answers) => {
          if (signal.aborted) return;
          const listed = new Set(latest.current.state.rows.map((row) => row.id));
          const changed: DocumentRow[] = [];
          const removed: number[] = [];
          let askServer = false;
          for (const answer of answers) {
            if (!answer) continue;
            const { id, row } = answer;
            const fits = row === null ? false : latest.current.belongs(row);
            if (row === null || fits === false) removed.push(id);
            else if (fits || listed.has(id)) changed.push(row);
            else askServer = true;
          }
          dispatch({ type: "patch", changed, removed });
          // A row that drops out moves the others up, past a page still to come.
          const running = latest.current.state.phase !== "idle";
          const shifted = running && removed.some((id) => listed.has(id));
          if (askServer || shifted) refresh();
        })
        .catch((err: unknown) => {
          if (!signal.aborted && !isAbortError(err)) refresh();
        });
    },
    [refresh],
  );

  const removeRows = useCallback(
    (ids: readonly number[]) => {
      // An answer still on its way must not bring one back.
      for (const id of ids) versions.current.set(id, (versions.current.get(id) ?? 0) + 1);
      dispatch({ type: "patch", changed: [], removed: [...ids] });
    },
    [],
  );

  const { nextPage: _nextPage, changes: _changes, loadedFor, ...visible } = state;
  return {
    ...visible,
    stale: loadedFor !== null && loadedFor !== params,
    resultKey: loadedFor,
    retry: useCallback(() => {
      const { loadedFor: done, nextPage: next } = latest.current.state;
      load(done === params ? next : 1);
    }, [load, params]),
    refresh,
    refreshRows,
    removeRows,
  };
}
