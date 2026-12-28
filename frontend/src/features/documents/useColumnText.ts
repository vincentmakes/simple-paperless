import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import { useTagTree } from "@/hooks/useTagTree";
import type { ReferenceKind } from "@/types";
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
  const { statusOf } = useReferenceData();
  const nameOf = useReferenceName();
  const name = useCallback(
    (kind: ReferenceKind, id: number | null) =>
      id === null || statusOf(kind, id) === "pending" ? "" : (nameOf(kind, id) ?? ""),
    [statusOf, nameOf],
  );
  const { sort: sortTags } = useTagTree();
  return useMemo(() => ({ name, sortTags }), [name, sortTags]);
}
