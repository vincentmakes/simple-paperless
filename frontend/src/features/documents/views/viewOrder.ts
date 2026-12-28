/** Between the order of the list and the one Paperless-ngx keeps with a saved view. */
import type { DocumentOrdering, DocumentOrderingField, DocumentRow, ViewFilters } from "@/types";
import { DEFAULT_SORT, type ColumnId, type SortChoice } from "../prefs";

/**
 * The columns Paperless-ngx can sort by. The others have no order of their own there. The id of
 * each is also the name of its field in a row, which `movesRow` relies on.
 */
const FIELDS: Partial<Record<ColumnId, DocumentOrderingField>> = {
  title: "title",
  correspondent: "correspondent__name",
  document_type: "document_type__name",
  created: "created",
  added: "added",
  modified: "modified",
  archive_serial_number: "archive_serial_number",
  page_count: "page_count",
};

/** Whether the server can sort by this column, for a view as for a long list. */
export const canServerSort = (column: ColumnId): boolean => FIELDS[column] !== undefined;

/** `null` for an order that cannot be saved, by relevance among them. */
export function toOrdering(sort: SortChoice | null): DocumentOrdering | null {
  const field = sort && FIELDS[sort.column];
  if (!field) return null;
  return sort.direction === "desc" ? `-${field}` : field;
}

/**
 * The order an ordering stands for in a list with or without a search; `null`
 * is by relevance. An unknown ordering is what a list starts with by itself.
 */
export function fromOrdering(
  ordering: DocumentOrdering | null,
  searching: boolean,
): SortChoice | null {
  const field = ordering?.replace(/^-/, "");
  const column = (Object.keys(FIELDS) as ColumnId[]).find((id) => FIELDS[id] === field);
  if (field === undefined || column === undefined) return searching ? null : DEFAULT_SORT;
  return { column, direction: ordering?.startsWith("-") ? "desc" : "asc" };
}

/**
 * Whether an edit may give a row another place in a list that the server sorts. Without an
 * ordering it sorts by `created`; in a search by relevance, of which nothing is known here.
 */
export function movesRow(
  before: DocumentRow,
  after: DocumentRow,
  ordering: DocumentOrdering | null,
): boolean {
  const { column } = fromOrdering(ordering, false) ?? DEFAULT_SORT;
  const field = column as keyof DocumentRow;
  return before[field] !== after[field];
}

export const sameSort = (a: SortChoice | null, b: SortChoice | null) =>
  a?.column === b?.column && a?.direction === b?.direction;

export interface OrderedView {
  filters: ViewFilters;
  ordering: DocumentOrdering | null;
}

/** The order of the list while a view is open and nobody chose another one. */
export function orderOfView(view: OrderedView, searching: boolean): SortChoice | null {
  // A search the view does not have starts by relevance, as anywhere else.
  if (searching && !view.filters.query) return null;
  return fromOrdering(view.ordering, searching);
}
