import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import {
  changedFields,
  serverErrors,
  toValues,
  validate,
  type DocumentField,
} from "@/features/document-detail/documentForm";
import { problemText } from "@/features/document-detail/problemText";
import { useNotify } from "@/hooks/useNotify";
import { useReferenceName } from "@/hooks/useReferenceData";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { appEvents } from "@/lib/appEvents";
import type { DocumentDetail, DocumentRow } from "@/types";
import { toRow } from "../useDocuments";

export type QuickField = Exclude<DocumentField, "archive_serial_number">;
type SingleField = Exclude<QuickField, "tags">;
type Errors = Partial<Record<QuickField, string>>;

/** One message at a time offers an Undo, and it is for the latest change. */
const MESSAGE = "quick-edit";

interface Change {
  field: QuickField;
  /**
   * Applied to what is stored when its turn comes, not to what was on screen: the
   * change before it may have failed.
   */
  apply: (stored: DocumentRow) => DocumentRow;
  said: () => string;
  /** The way back from here, given what was stored before. Absent for an Undo. */
  revert?: (before: DocumentRow) => Change["apply"];
}

interface Entry {
  /** As the list has it. */
  row: DocumentRow;
  /** The server's answer to the latest change, and the row it is newer than. */
  saved?: { document: DocumentRow; over: DocumentRow };
  /** In the order they were made. The first one is on its way. */
  waiting: readonly Change[];
  sending: boolean;
}

const time = (document: DocumentRow) => Date.parse(document.modified);

/** The latest confirmed state. The list learns of a change a moment after the panel. */
function storedOf({ row, saved }: Pick<Entry, "row" | "saved">): DocumentRow {
  return saved && (row === saved.over || time(row) < time(saved.document)) ? saved.document : row;
}

const shownOf = (entry: Entry) =>
  entry.waiting.reduce((document, change) => change.apply(document), storedOf(entry));

export interface QuickEdit {
  /** With the changes that are still on their way. */
  document: DocumentRow;
  errors: Errors;
  /** `false`: refused before it was sent, and `errors` says why. */
  set: <K extends SingleField>(field: K, value: DocumentRow[K]) => boolean;
  addTag: (id: number) => void;
  removeTag: (id: number) => void;
  /** The field is back to what is stored. */
  clearError: (field: QuickField) => void;
}

/**
 * Edits of the document in the preview, each saved as it is made: one field per request, and
 * one request after the other for the same document. A change shows at once and is taken back
 * when it fails. `onSaved` gets each confirmed state.
 */
export function useQuickEdit(
  row: DocumentRow | null,
  onSaved: (document: DocumentRow) => void,
): QuickEdit | null {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  const nameOf = useReferenceName();
  // Those of rows shown before stay: their requests may still be running.
  const [entries] = useState(() => new Map<number, Entry>());
  const [, render] = useReducer((n: number) => n + 1, 0);
  const [errors, setErrors] = useState<{ id?: number; fields: Errors }>({ fields: {} });
  const lastChange = useRef<Change | null>(null);
  const id = row?.id;

  const latest = useRef({ id, onSaved, nameOf });
  useLayoutEffect(() => {
    latest.current = { id, onSaved, nameOf };
    const entry = row && entries.get(row.id);
    if (entry) entry.row = row;
  });

  // What is said about one document must not be read as being about the next.
  useEffect(
    () => () => {
      setErrors({ fields: {} });
      notify.dismiss(MESSAGE);
    },
    [id, notify],
  );

  /** Only about the document that is shown. */
  const setError = useCallback((of: number, field: QuickField, message: string | undefined) => {
    if (latest.current.id !== of) return;
    setErrors((now) => ({ id: of, fields: { ...(now.id === of && now.fields), [field]: message } }));
  }, []);

  const fail = useCallback(
    (entry: Entry, field: QuickField, err: unknown) => {
      if (latest.current.id !== entry.row.id) {
        // Not a word would leave the user believing that it was saved.
        if (err instanceof ApiError && err.code === "not_authenticated") return;
        const title = storedOf(entry).title;
        notify.error(t("preview.notSaved", { title, reason: apiErrorMessage(err, t) }));
        return;
      }
      const refused = err instanceof ApiError && err.code === "validation_error";
      const { byField, rest } = serverErrors(refused ? err.fields : undefined);
      const message = byField[field];
      if (message) setError(entry.row.id, field, message);
      if (rest || !message) notify.apiError(err);
    },
    [notify, setError, t],
  );

  /** Send what is waiting for one document, one after the other. */
  const send = useCallback(
    async (entry: Entry, enqueue: (entry: Entry, change: Change) => void) => {
      if (entry.sending) return;
      entry.sending = true;
      while (entry.waiting.length > 0) {
        const [change] = entry.waiting;
        const before = storedOf(entry);
        const patch = changedFields(before, toValues(change.apply(before)));
        const done = () => {
          entry.waiting = entry.waiting.slice(1);
          render();
        };
        if (Object.keys(patch).length === 0) {
          done();
          continue;
        }
        let saved: DocumentRow;
        try {
          saved = toRow(await api.patch<DocumentDetail>(`/documents/${before.id}`, patch));
        } catch (err) {
          done();
          fail(entry, change.field, err);
          continue;
        }
        entry.saved = { document: saved, over: entry.row };
        done();
        latest.current.onSaved(saved);
        appEvents.emit("documentsChanged", { ids: [saved.id] });
        if (latest.current.id !== saved.id || lastChange.current !== change) continue;
        const { revert } = change;
        notify.success(change.said(), {
          key: MESSAGE,
          action: revert && {
            label: t("preview.undo"),
            onClick: () => {
              // The button is still there while its message fades out.
              if (lastChange.current !== change) return;
              enqueue(entry, {
                field: change.field,
                apply: revert(before),
                said: () => t("preview.undone"),
              });
            },
          },
        });
      }
      entry.sending = false;
    },
    [fail, notify, t],
  );

  const enqueue = useCallback(
    (entry: Entry, change: Change) => {
      lastChange.current = change;
      notify.dismiss(MESSAGE);
      entry.waiting = [...entry.waiting, change];
      render();
      void send(entry, enqueue);
    },
    [notify, send],
  );

  // Bound to the document: a picker that creates an entry answers later, perhaps after the
  // panel has moved on, and means the document it was opened for.
  const actions = useMemo(() => {
    if (!row) return null;
    const known = () => entries.get(row.id) ?? { row, waiting: [], sending: false };
    const change = (next: Change) => {
      const entry = known();
      entries.set(row.id, entry);
      enqueue(entry, next);
    };
    const say = (field: QuickField, message?: string) => setError(row.id, field, message);
    const plus = (tag: number) => (document: DocumentRow) =>
      document.tags.includes(tag) ? document : { ...document, tags: [...document.tags, tag] };
    const minus = (tag: number) => (document: DocumentRow) => ({
      ...document,
      tags: document.tags.filter((other) => other !== tag),
    });
    const tagName = (tag: number) => latest.current.nameOf("tags", tag) ?? "";
    const said: Record<SingleField, () => string> = {
      title: () => t("preview.titleChanged"),
      correspondent: () => t("preview.correspondentChanged"),
      document_type: () => t("preview.documentTypeChanged"),
      storage_path: () => t("preview.storagePathChanged"),
      created: () => t("preview.createdChanged"),
    };

    const set: QuickEdit["set"] = (field, value) => {
      const document = shownOf(known());
      const values = { ...toValues(document), [field]: value };
      const patch = changedFields(document, values);
      const problem = validate(patch, values)[field];
      say(field, problem && problemText(problem, t));
      if (problem) return false;
      if (field in patch) {
        change({
          field,
          apply: (stored) => ({ ...stored, [field]: patch[field] }),
          said: said[field],
          revert: (before) => (stored) => ({ ...stored, [field]: before[field] }),
        });
      }
      return true;
    };
    const addTag = (tag: number) => {
      say("tags");
      if (shownOf(known()).tags.includes(tag)) return;
      const message = () => t("preview.tagAdded", { name: tagName(tag) });
      change({ field: "tags", apply: plus(tag), said: message, revert: () => minus(tag) });
    };
    const removeTag = (tag: number) => {
      say("tags");
      if (!shownOf(known()).tags.includes(tag)) return;
      const message = () => t("preview.tagRemoved", { name: tagName(tag) });
      change({ field: "tags", apply: minus(tag), said: message, revert: () => plus(tag) });
    };
    return { set, addTag, removeTag, clearError: (field: QuickField) => say(field) };
  }, [row, entries, enqueue, setError, t]);

  if (!row || !actions) return null;
  const entry = entries.get(row.id);
  return { document: entry ? shownOf({ ...entry, row }) : row, errors: errors.id === row.id ? errors.fields : {}, ...actions };
}
