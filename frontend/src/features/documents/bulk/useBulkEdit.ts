import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import { useNotify } from "@/hooks/useNotify";
import { appEvents } from "@/lib/appEvents";
import type { BulkEditRequest } from "@/types";

/** The most documents the gateway takes in one call. */
export const MAX_PER_CALL = 1000;

type WithoutDocuments<T> = T extends unknown ? Omit<T, "documents"> : never;
export type BulkAction = WithoutDocuments<BulkEditRequest>;

export interface BulkEdit {
  busy: boolean;
  /** Resolves to whether it worked; a failure has been shown by then. */
  run: (ids: readonly number[], action: BulkAction) => Promise<boolean>;
}

/** Change many documents at once and tell the app about it. */
export function useBulkEdit(onDeleted: (ids: readonly number[]) => void): BulkEdit {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (ids: readonly number[], action: BulkAction) => {
      setBusy(true);
      const done: number[] = [];
      let failure: unknown = null;
      try {
        for (let i = 0; i < ids.length; i += MAX_PER_CALL) {
          const documents = ids.slice(i, i + MAX_PER_CALL);
          await api.post("/documents/bulk-edit", { documents, ...action });
          done.push(...documents);
        }
      } catch (err) {
        failure = err;
      }
      setBusy(false);
      if (done.length > 0) {
        if (action.action === "delete") {
          onDeleted(done);
          // Asking for each deleted document would only collect "not found".
          appEvents.emit("documentsChanged");
        } else {
          appEvents.emit("documentsChanged", { ids: done });
        }
      }
      if (failure) {
        notify.apiError(failure);
        return false;
      }
      const count = done.length;
      notify.success(
        action.action === "delete" ? t("bulk.deleted", { count }) : t("bulk.updated", { count }),
      );
      return true;
    },
    [notify, onDeleted, t],
  );
  return { busy, run };
}
