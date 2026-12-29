import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useReferenceName } from "@/hooks/useReferenceData";
import { useTagTree } from "@/hooks/useTagTree";
import { listNames } from "@/lib/listNames";
import { isInInbox } from "@/lib/tagTree";
import type { DocumentRow } from "@/types";

export interface DoneText {
  text: string;
  /** Whether the document has really left the inbox. */
  left: boolean;
}

/**
 * What to say after "Remove from inbox", wherever it was pressed. `before` are the tags the request started from,
 * and what became of them is read from the server's answer.
 */
export function useDoneText(): (before: readonly number[], saved: DocumentRow) => DoneText {
  const { t, i18n } = useTranslation("detail");
  const nameOf = useReferenceName();
  const tree = useTagTree();
  return useCallback(
    (before, saved) => {
      if (isInInbox(saved.tags, tree.inbox)) {
        return { text: t("done.stillThere", { title: saved.title }), left: false };
      }
      const along = tree.goneWithInbox(before, saved.tags).filter((id) => !tree.inbox.includes(id));
      if (along.length === 0) return { text: t("done.removed"), left: true };
      const names = listNames(
        tree.sort(along).map((id) => nameOf("tags", id) ?? ""),
        i18n.resolvedLanguage,
      );
      return { text: t("done.removedWithBelow", { names }), left: true };
    },
    [t, i18n, nameOf, tree],
  );
}
