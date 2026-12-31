import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { api, isAbortError } from "@/api/client";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { isGone } from "@/lib/isGone";
import type { DocumentDetail, DocumentOrdering, DocumentPage, DocumentRow } from "@/types";
import { requestParams } from "./filters";
import { movesRow } from "./views/viewOrder";

export const PAGE_SIZE = 500;
/** More changed documents than this are cheaper to reload with the list. */
export const MAX_SINGLE_FETCHES = 20;

/**
 * - `loading`: the first page is on its way; `rows` are those of the request before
 * - `appending`: some pages are in `rows`, more are coming
 * - `refreshing`: `rows` are being checked for changes
 * - `idle`: nothing is running, with or without an error
 */
export type LoadPhase = "loading" | "appending" | "refreshing" | "idle";

export interface LoadOptions {
  /** Up to this many documents, a list is loaded whole. */
  max: number;
  /** The order in which a list longer than `max` comes; `null` leaves it to the server. */
  ordering: DocumentOrdering | null;
  /** The list has to be loaded at once, as grouping needs it. It ends at `max` then. */
  whole: boolean;
  /**
   * Ask for nothing yet: what the list is of is still being found out. Only before the first load,
   * which begins as soon as this is over.
   */
  hold?: boolean;
}

/** Everything that decides which rows come, and in which order. */
interface ListRequest extends Omit<LoadOptions, "hold"> {
  params: string;
}

interface State {
  rows: DocumentRow[];
  /** How many documents match on the server; `null` until it said so. */
  total: number | null;
  phase: LoadPhase;
  error: Error | null;
  /** The server has more documents than a list loaded whole takes. */
  capped: boolean;
  /** Too long to be loaded whole: `rows` are in the server's order, and more come on demand. */
  long: boolean;
  /** `loadMore` has something to load. */
  hasMore: boolean;
  /** The request `rows` came with; `null` until the first answer. */
  loaded: ListRequest | null;
  /** The request that was sent last. */
  asked: ListRequest | null;
  /** The page after those in `rows`. */
  nextPage: number;
  /** `nextPage` is no place to go on from: `rows` were to be replaced, or there is no such page. */
  startOver: boolean;
  /** Nobody asked for the refresh that was started last, see `RefreshOptions`. */
  quiet: boolean;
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
  long: false,
  hasMore: false,
  loaded: null,
  asked: null,
  nextPage: 1,
  startOver: false,
  quiet: false,
  changes: new Map(),
};

type Action =
  | { type: "start"; phase: LoadPhase; request: ListRequest; quiet?: boolean }
  /** `last`: none is asked for after this page. */
  | { type: "page"; request: ListRequest; page: DocumentPage; long: boolean; last: boolean }
  /** `page` is the last of those that `rows` are made of. */
  | { type: "replace"; request: ListRequest; rows: DocumentRow[]; page: DocumentPage; long: boolean }
  | { type: "failed"; error: Error }
  /** A quiet refresh failed: as if it had never been started. */
  | { type: "gaveUp" }
  | { type: "patch"; changed: DocumentRow[]; removed: number[] };

const isLong = ({ whole, max }: ListRequest, count: number) => !whole && count > max;

/** An operator may set the limit below the size of a page. */
const pageSize = ({ max }: ListRequest) => Math.min(PAGE_SIZE, max);

const sameRequest = (a: ListRequest, b: ListRequest) =>
  a.params === b.params && a.max === b.max && a.ordering === b.ordering && a.whole === b.whole;

/**
 * Whether the rows need no other request than the one they came with. A list that is loaded
 * whole is sorted and grouped in the browser, so it serves every order.
 */
function serves({ loaded, asked, long, capped, total }: State, request: ListRequest): boolean {
  // Before the first answer there are no rows, and after another question others are on their way.
  if (!loaded || asked?.params !== request.params) return false;
  if (sameRequest(loaded, request) && sameRequest(asked, request)) return true;
  return (
    loaded.params === request.params &&
    loaded.max === request.max &&
    !long &&
    // `total` alone does not tell: edits count it down, also below the limit.
    !capped &&
    total !== null &&
    total <= request.max
  );
}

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

/** What the last page that was fetched says about the documents after it. */
function whatIsLeft(rows: DocumentRow[], page: DocumentPage, long: boolean, max: number) {
  return {
    total: page.count,
    long,
    hasMore: long && page.has_next,
    capped: !long && page.count > rows.length && (page.has_next || rows.length >= max),
    nextPage: page.page + 1,
  };
}

/** Fetched rows with the changes on top that they may not know of yet. */
function withChanges(state: State): State {
  const changes = [...state.changes];
  // Only the server knows the place of a row in a long list. One that is not
  // in these pages has moved to another.
  const known = state.long && new Set(state.rows.map((row) => row.id));
  return patchRows(
    state,
    changes.flatMap(([id, row]) => (row && (!known || known.has(id)) ? row : [])),
    changes.flatMap(([id, row]) => (row ? [] : id)),
  );
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "start":
      // Every page is asked for after this, and knows of all changes so far.
      return {
        ...state,
        phase: action.phase,
        asked: action.request,
        quiet: action.quiet ?? false,
        // One that may fail in silence leaves it there until it knows better.
        error: action.quiet ? state.error : null,
        changes: INITIAL.changes,
      };
    case "page": {
      const { page, request, long, last } = action;
      const max = long ? Infinity : request.max;
      const rows = appendNew(page.page === 1 ? [] : state.rows, page.results, max);
      const left = whatIsLeft(rows, page, long, request.max);
      return withChanges({
        ...state,
        rows,
        ...left,
        capped: last && left.capped,
        phase: last ? "idle" : "appending",
        error: null,
        loaded: request,
        startOver: false,
      });
    }
    case "replace": {
      const { rows, page, request, long } = action;
      return withChanges({
        ...state,
        rows,
        ...whatIsLeft(rows, page, long, request.max),
        phase: "idle",
        error: null,
        loaded: request,
        startOver: false,
      });
    }
    case "failed":
      return {
        ...state,
        phase: "idle",
        error: action.error,
        // The list has become too short for the page.
        startOver: state.phase !== "appending" || isGone(action.error),
      };
    case "gaveUp":
      return { ...state, phase: "idle" };
    case "patch": {
      const changes = new Map(state.changes);
      for (const row of action.changed) changes.set(row.id, row);
      for (const id of action.removed) changes.set(id, null);
      return { ...patchRows(state, action.changed, action.removed), changes };
    }
  }
}

/** Only what a list row holds: a document's text would pile up in memory. */
export function toRow(detail: DocumentDetail): DocumentRow {
  const { content: _c, notes: _n, ...row } = detail;
  return row;
}

type Shown = Pick<State, "rows" | "total" | "phase" | "error" | "capped" | "long" | "hasMore" | "quiet">;

export interface RefreshOptions {
  /**
   * Nobody asked for it, so nobody is told when it fails, and what is on screen stays as it is. Without
   * a list to keep, or in place of a load that is not quiet, it is one like any other.
   */
  quiet?: boolean;
}

export interface DocumentsLoader extends Shown {
  /** `rows` still belong to other filters than the current ones. */
  stale: boolean;
  /** Changes with every new result, but not with a refresh of the same one. */
  resultKey: string | null;
  /** Append the next page of a long list. Does nothing while that is not possible. */
  loadMore: () => void;
  /** Go on after an error, where it stopped. */
  retry: () => void;
  /** Load everything again without taking the rows off the screen. */
  refresh: (options?: RefreshOptions) => void;
  /** These documents changed: fetch just them, or everything when they are many. */
  refreshRows: (ids: readonly number[]) => void;
  /** These documents are gone: take them off without asking the server. */
  removeRows: (ids: readonly number[]) => void;
}

function fetchPage(request: ListRequest, page: number, signal: AbortSignal) {
  const { params, ordering } = request;
  const query = [
    ...(params ? [requestParams(params)] : []),
    ...(ordering ? [`ordering=${ordering}`] : []),
    `page=${page}`,
    `page_size=${pageSize(request)}`,
  ];
  return api.get<DocumentPage>(`/documents?${query.join("&")}`, { signal });
}

/**
 * The documents matching `params` (a query string without paging), page by page. The first page
 * is there at once. The rest follows by itself, up to `max`; when there are more, each `loadMore`
 * brings a page, and the server sorts. `belongs` says whether a changed document still matches;
 * `null` means only the server knows.
 */
export function useDocuments(
  params: string,
  options: LoadOptions,
  belongs: (row: DocumentRow) => boolean | null,
): DocumentsLoader {
  const { max, whole, hold = false } = options;
  // A list loaded whole is sorted in the browser.
  const ordering = whole ? null : options.ordering;
  const request: ListRequest = { params, max, ordering, whole };
  const [state, dispatch] = useReducer(reducer, INITIAL);
  const { run } = useLatestRequest();
  const latest = useRef({ state, request, belongs, hold });
  // Before the effects of the grid, which asks for more as soon as it has new rows.
  useLayoutEffect(() => {
    latest.current = { state, request, belongs, hold };
  });
  // A run in flight, known at once: `state` says so only after the next render.
  const running = useRef<false | "loud" | "quiet">(false);

  const load = useCallback(
    (firstPage: number, request: ListRequest) =>
      void run(async ({ signal, isCurrent }) => {
        running.current = "loud";
        dispatch({ type: "start", phase: firstPage === 1 ? "loading" : "appending", request });
        try {
          let long = firstPage > 1 && latest.current.state.long;
          let fetched = (firstPage - 1) * pageSize(request);
          for (let page = firstPage; ; page += 1) {
            const answer = await fetchPage(request, page, signal);
            if (!isCurrent()) return;
            long ||= isLong(request, answer.count);
            fetched += answer.results.length;
            const last = long || !answer.has_next || fetched >= request.max;
            dispatch({ type: "page", request, page: answer, long, last });
            if (last) return;
          }
        } catch (err) {
          if (isCurrent() && !isAbortError(err)) dispatch({ type: "failed", error: err as Error });
        } finally {
          // A run that was given up must not end the one that took its place.
          if (isCurrent()) running.current = false;
        }
      }),
    [run],
  );

  const refresh = useCallback((options: RefreshOptions = {}) => {
    const { state, request, hold } = latest.current;
    // Whatever changed meanwhile, the first load comes after it.
    if (hold) return;
    const { long: wasLong, phase, error, nextPage } = state;
    // It takes the place of what runs now. Somebody may be waiting for that, and has to hear of a failure.
    const quiet = options.quiet === true && running.current !== "loud";
    // Nothing complete to keep on screen: this is an ordinary load. A quiet one keeps what is there.
    if (!serves(state, request) || (!wasLong && (phase === "appending" || (error && !quiet)))) {
      load(1, request);
      return;
    }
    // As many as there are now, or the place on screen might be gone.
    const pages = Math.max(nextPage - 1, 1);
    void run(async ({ signal, isCurrent }) => {
      running.current = quiet ? "quiet" : "loud";
      dispatch({ type: "start", phase: "refreshing", request, quiet });
      try {
        let rows: DocumentRow[] = [];
        let long = false;
        let fetched = 0;
        for (let page = 1; ; page += 1) {
          const answer = await fetchPage(request, page, signal);
          if (!isCurrent()) return;
          long ||= isLong(request, answer.count);
          rows = appendNew(rows, answer.results, long ? Infinity : request.max);
          fetched += answer.results.length;
          const enough = long ? page >= pages : fetched >= request.max;
          if (!answer.has_next || enough) {
            dispatch({ type: "replace", request, rows, page: answer, long });
            return;
          }
        }
      } catch (err) {
        if (isCurrent() && !isAbortError(err)) {
          dispatch(quiet ? { type: "gaveUp" } : { type: "failed", error: err as Error });
        }
      } finally {
        if (isCurrent()) running.current = false;
      }
    });
  }, [run, load]);

  // Also when an answer to an older request turns out to be a long list: its order is the old one.
  const served = serves(state, request);
  useEffect(() => {
    if (!served && !hold) load(1, { params, max, ordering, whole });
  }, [served, hold, params, max, ordering, whole, load]);

  const loadMore = useCallback(() => {
    const { state, request } = latest.current;
    const { hasMore, phase, error, nextPage } = state;
    // The grid may report the end several times before the next render, or right after `refresh`.
    if (running.current || phase !== "idle") return;
    if (!hasMore || error || !serves(state, request)) return;
    load(nextPage, request);
  }, [load]);

  const retry = useCallback(() => {
    const { state, request } = latest.current;
    const { loaded, nextPage, startOver } = state;
    // With the request of the pages before: another order would have other pages.
    if (loaded && !startOver && serves(state, request)) load(nextPage, loaded);
    else refresh();
  }, [load, refresh]);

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
      if (latest.current.hold) return;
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
            if (isGone(err)) return null;
            throw err;
          });
        return versions.current.get(id) === version ? { id, row } : undefined;
      };
      Promise.all(ids.map(fetchOne))
        .then((answers) => {
          if (signal.aborted) return;
          const { state, request } = latest.current;
          const { long, capped } = state;
          const listed = new Map(state.rows.map((row) => [row.id, row]));
          const changed: DocumentRow[] = [];
          const removed: number[] = [];
          let askServer = false;
          let moved = false;
          for (const answer of answers) {
            if (!answer) continue;
            const { id, row } = answer;
            const before = listed.get(id);
            const fits = row === null ? false : latest.current.belongs(row);
            if (row === null || fits === false) removed.push(id);
            // A new row has its place in a long list from the server.
            else if (before || (fits && !long)) {
              changed.push(row);
              moved ||= long && before !== undefined && movesRow(before, row, request.ordering);
            } else askServer = true;
          }
          dispatch({ type: "patch", changed, removed });
          // A row that drops out or moves in the server's order moves others as well, past a page
          // still to come. Into a capped list, one from beyond its end moves up.
          const unfinished = state.phase !== "idle" || state.hasMore;
          const droppedOut = removed.some((id) => listed.has(id));
          if (askServer || (unfinished && moved) || ((unfinished || capped) && droppedOut)) refresh();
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

  const { rows, total, phase, error, capped, long, hasMore, quiet, loaded } = state;
  return {
    rows,
    total,
    phase,
    error,
    capped,
    long,
    hasMore,
    quiet,
    stale: loaded !== null && loaded.params !== params,
    resultKey: loaded?.params ?? null,
    loadMore,
    retry,
    refresh,
    refreshRows,
    removeRows,
  };
}
