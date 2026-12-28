import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import type { ReferenceKind } from "@/types";
import { inboxFirst } from "./useGroupAxes";
import type { ColumnId } from "./prefs";

/** The headings of the columns, also used by the column and sort menus. */
export function useColumnLabels(): Record<ColumnId, string> {
  const { t } = useTranslation("documents");
  return useMemo(
    () => ({
      file_type: t("columns.fileType"),
      title: t("columns.title"),
      correspondent: t("columns.correspondent"),
      document_type: t("columns.documentType"),
      storage_path: t("columns.storagePath"),
      tags: t("columns.tags"),
      created: t("columns.created"),
      added: t("columns.added"),
      archive_serial_number: t("columns.asn"),
      page_count: t("columns.pages"),
      modified: t("columns.modified"),
      original_file_name: t("columns.fileName"),
    }),
    [t],
  );
}

/** Names as cells show them: empty when nothing is set or not known *yet*. */
export function useCellNames() {
  const { tags, statusOf } = useReferenceData();
  const nameOf = useReferenceName();
  const name = useCallback(
    (kind: ReferenceKind, id: number | null) =>
      id === null || statusOf(kind, id) === "pending" ? "" : (nameOf(kind, id) ?? ""),
    [statusOf, nameOf],
  );
  const position = useMemo(
    () => new Map(inboxFirst(tags).map((tag, i) => [tag.id, i])),
    [tags],
  );
  /** Tags in the order they have everywhere: inbox first, then by name. */
  const sortTags = useCallback(
    (ids: readonly number[]) =>
      [...ids].sort((a, b) => (position.get(a) ?? Infinity) - (position.get(b) ?? Infinity) || a - b),
    [position],
  );
  return useMemo(() => ({ name, sortTags }), [name, sortTags]);
}
