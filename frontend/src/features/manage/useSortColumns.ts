import { useTranslation } from "react-i18next";
import type { ReferenceKind } from "@/types";
import type { SortKey } from "./referenceRows";

/** What the entries of a kind can be sorted by. */
export function useSortColumns(kind: ReferenceKind): { key: SortKey; label: string }[] {
  const { t } = useTranslation("manage");
  return [
    { key: "name", label: t("columns.name") },
    { key: "documents", label: t("columns.documents") },
    ...(kind === "correspondents"
      ? [{ key: "lastCorrespondence" as const, label: t("columns.lastCorrespondence") }]
      : []),
  ];
}
