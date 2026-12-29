import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { appEvents } from "@/lib/appEvents";
import { followTask, type TaskOutcome } from "@/lib/followTask";
import type { BulkEditAccepted, BulkEditRequest } from "@/types";

/** The most documents the gateway takes in one call. */
export const MAX_PER_CALL = 1000;

type WithoutDocuments<T> = T extends unknown ? Omit<T, "documents"> : never;
export type BulkAction = WithoutDocuments<BulkEditRequest>;

export interface BulkEdit {
  busy: boolean;
  /** The `name` of the change that is running, if it was given one. */
  running: string | null;
  /** Resolves to whether it worked; a failure has been shown by then. */
  run: (ids: readonly number[], action: BulkAction, options?: BulkRunOptions) => Promise<boolean>;
}

export interface BulkRunOptions {
  /** For a control that shows its own change running, see `running`. */
  name?: string;
  /** The message for a change that is confirmed, in place of "3 documents updated". */
  said?: (count: number) => string;
}

/**
 * How long to wait for a change that Paperless-ngx queued. Longer than a
 * change to many documents usually takes, shorter than anyone's patience.
 */
export const QUEUE_TIMEOUT_MS = 60_000;

interface Sent {
  documents: number[];
  outcome: TaskOutcome["status"];
}

/**
 * Change many documents at once and tell the app about it. It goes on when the page is left, but
 * not after the session it was started in.
 */
export function useBulkEdit(): BulkEdit {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  const { sessionSignal } = useAuth();
  const [current, setCurrent] = useState<{ name: string | null } | null>(null);

  const run = useCallback<BulkEdit["run"]>(
    async (ids, action, { name = null, said } = {}) => {
      setCurrent({ name });
      const accepted: { documents: number[]; taskId: string | null }[] = [];
      let refusal: unknown = null;
      try {
        for (let i = 0; i < ids.length; i += MAX_PER_CALL) {
          if (sessionSignal.aborted) break;
          const documents = ids.slice(i, i + MAX_PER_CALL);
          const { task_id: taskId } = await api.post<BulkEditAccepted>("/documents/bulk-edit", {
            documents,
            ...action,
          });
          accepted.push({ documents, taskId });
        }
      } catch (err) {
        refusal = err;
      }
      // From version 3.5 on, "accepted" can mean "queued": nothing has changed yet.
      let message: string | null = null;
      const sent = await Promise.all(
        accepted.map(async ({ documents, taskId }): Promise<Sent> => {
          if (taskId === null) return { documents, outcome: "success" };
          const outcome = await followTask(taskId, {
            timeoutMs: QUEUE_TIMEOUT_MS,
            signal: sessionSignal,
          });
          if (outcome.status === "failure") message ??= outcome.message;
          return { documents, outcome: outcome.status };
        }),
      );
      setCurrent(null);
      if (sessionSignal.aborted) return false;

      const documentsOf = (parts: Sent[]) => parts.flatMap(({ documents }) => documents);
      const done = documentsOf(sent.filter(({ outcome }) => outcome === "success"));
      const deleting = action.action === "delete";
      if (deleting && done.length > 0) {
        appEvents.emit("documentsChanged", { ids: done, deleted: true });
      }
      // Whatever became of the others, the server knows better than this list.
      const look = documentsOf(deleting ? sent.filter(({ outcome }) => outcome !== "success") : sent);
      if (look.length > 0) appEvents.emit("documentsChanged", { ids: look });

      if (refusal) {
        notify.apiError(refusal);
        return false;
      }
      if (sent.some(({ outcome }) => outcome === "failure")) {
        notify.error(message ? t("bulk.failedBecause", { message }) : t("bulk.failed"));
        return false;
      }
      if (sent.some(({ outcome }) => outcome === "unknown")) {
        notify.info(t("bulk.unconfirmed"));
        return true;
      }
      const count = done.length;
      if (said) notify.success(said(count));
      else notify.success(deleting ? t("bulk.deleted", { count }) : t("bulk.updated", { count }));
      return true;
    },
    [notify, sessionSignal, t],
  );
  return { busy: current !== null, running: current?.name ?? null, run };
}
