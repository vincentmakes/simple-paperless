import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import { useDoneText } from "@/features/document-detail/useDoneText";
import { useAppEvent } from "@/hooks/useAppEvent";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { useInboxTagIds, useTagTree } from "@/hooks/useTagTree";
import { appEvents, type AppEvents } from "@/lib/appEvents";
import { isInInbox } from "@/lib/tagTree";
import type { DocumentDetail, DocumentRow } from "@/types";
import { useNotSaved } from "./useNotSaved";

/** One message at a time offers an Undo, and it is for the latest change. */
const MESSAGE = "remove-from-inbox";

export interface RemoveFromInbox {
  /** `false`: it failed, and the user was told. A document that is on its way already is left alone. */
  removeFromInbox: (row: DocumentRow) => Promise<boolean>;
  /** The documents whose request is on its way. */
  pending: ReadonlySet<number>;
}

/**
 * Takes a document of the list out of the inbox. It is read first: the row may be hours old, and
 * both the message and Undo are about what this very request took away. The preview panel has a
 * queue of its own for its one document, see `useQuickEdit`.
 */
export function useRemoveFromInbox(): RemoveFromInbox {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  const notSaved = useNotSaved();
  const tree = useTagTree();
  const inboxTagIds = useInboxTagIds();
  const doneText = useDoneText();
  const { sessionSignal } = useAuth();
  // The set knows at once, the state only after the next render.
  const busy = useRef(new Set<number>());
  const [pending, setPending] = useState<ReadonlySet<number>>(() => new Set());
  /** The change that the message on screen can undo. */
  const offered = useRef<{ id: number } | null>(null);

  const emitting = useRef(false);
  const emit = useCallback((payload: AppEvents["documentsChanged"]) => {
    emitting.current = true;
    appEvents.emit("documentsChanged", payload);
    emitting.current = false;
  }, []);
  // Undo sends the tags as they were after the change. Once somebody else has changed the document,
  // in the preview for example, that would take their change back too.
  useAppEvent("documentsChanged", ({ ids }) => {
    if (emitting.current || !offered.current || (ids && !ids.includes(offered.current.id))) return;
    offered.current = null;
    notify.dismiss(MESSAGE);
  });

  const run = useCallback(
    async ({ id, title }: DocumentRow, work: () => Promise<void>): Promise<boolean> => {
      if (busy.current.has(id)) return true;
      busy.current.add(id);
      setPending(new Set(busy.current));
      try {
        await work();
        return true;
      } catch (err) {
        if (sessionSignal.aborted) return false;
        notSaved(title, err);
        if (err instanceof ApiError && err.status === 404) emit({ ids: [id], deleted: true });
        return false;
      } finally {
        busy.current.delete(id);
        setPending(new Set(busy.current));
      }
    },
    [emit, notSaved, sessionSignal],
  );

  const removeFromInbox = useCallback(
    (row: DocumentRow) =>
      run(row, async () => {
        const { id } = row;
        const path = `/documents/${id}`;
        const before = await api.get<DocumentDetail>(path);
        if (sessionSignal.aborted) return;
        if (!isInInbox(before.tags, inboxTagIds)) {
          // Somebody else was faster. There is nothing to change or to undo, but the list is behind.
          emit({ ids: [id] });
          return;
        }
        // No list of tags: Paperless-ngx takes them off what the document has at that moment.
        const saved = await api.patch<DocumentDetail>(path, { remove_inbox_tags: true });
        if (sessionSignal.aborted) return;
        emit({ ids: [id] });

        // What the answer lacks, not what was expected to go.
        const gone = tree.goneWithInbox(before.tags, saved.tags);
        const change = { id };
        const undo = () => {
          // The button is still there while its message fades out.
          if (offered.current !== change || sessionSignal.aborted) return;
          offered.current = null;
          void run(saved, async () => {
            await api.patch<DocumentDetail>(path, { tags: tree.change(saved.tags, { add: gone }) });
            if (sessionSignal.aborted) return;
            emit({ ids: [id] });
            notify.success(t("preview.undone"), { key: MESSAGE });
          });
        };
        offered.current = gone.length > 0 ? change : null;
        const { text, left } = doneText(before.tags, saved);
        const say = left ? notify.success : notify.info;
        say(text, {
          key: MESSAGE,
          action: gone.length > 0 ? { label: t("preview.undo"), onClick: undo } : undefined,
        });
      }),
    [run, sessionSignal, inboxTagIds, emit, tree, doneText, notify, t],
  );

  return { removeFromInbox, pending };
}
