import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import { useNotSaved } from "@/features/documents/useNotSaved";
import { useAppEvent } from "@/hooks/useAppEvent";
import { useAuth } from "@/hooks/useAuth";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { useNotify } from "@/hooks/useNotify";
import { useOnReturn } from "@/hooks/useOnReturn";
import { useTagTree } from "@/hooks/useTagTree";
import { appEvents, type AppEvents } from "@/lib/appEvents";
import { isGone } from "@/lib/isGone";
import type { DocumentDetail, DocumentPatch } from "@/types";
import {
  changedFields,
  serverErrors,
  toValues,
  validate,
  type DocumentField,
  type DocumentValues,
} from "./documentForm";
import { problemText } from "./problemText";
import { useDoneText } from "./useDoneText";

type Errors = Partial<Record<DocumentField, string>>;

export interface DocumentForm {
  /** What the page shows: as the server had it last, except that unsaved changes keep what they were made on. */
  document: DocumentDetail;
  values: DocumentValues;
  errors: Errors;
  dirty: boolean;
  /** A change is on its way: the edits, the way out of the inbox, or the tag for the AI tool. */
  saving: boolean;
  set: <K extends DocumentField>(field: K, value: DocumentValues[K]) => void;
  /** Send the changes, if there are any. */
  save: () => Promise<void>;
  /**
   * Take the document out of the inbox. Only without unsaved changes, which it would not send. Resolves
   * to the stored document; `null` when nothing was changed, which has been said by then.
   */
  finish: () => Promise<DocumentDetail | null>;
  /**
   * Give the document this tag, on which an AI tool analyses it again. Only without unsaved changes,
   * like `finish`.
   */
  analyseAgain: (tag: number) => Promise<void>;
  discard: () => void;
}

/**
 * The unsaved edits of one document. `latest` is the newest that is known of it, and `onNews` receives what
 * the server says later: the answer to a change, and the document read again after a change that was made
 * elsewhere. While something is unsaved, that only brings another file, and the rest once it is not.
 */
export function useDocumentForm(
  latest: DocumentDetail,
  onNews: (document: DocumentDetail) => void,
): DocumentForm {
  const { t } = useTranslation("detail");
  const notify = useNotify();
  const { sessionSignal } = useAuth();
  const doneText = useDoneText();
  const tree = useTagTree();
  /** Only what the user touched; everything else follows the document. */
  const [edits, setEdits] = useState<Partial<DocumentValues>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const [stored, setStored] = useState(latest);
  const { file_version } = latest;
  const document = useMemo(
    () => (stored.file_version === file_version ? stored : { ...stored, file_version }),
    [stored, file_version],
  );
  const path = `/documents/${document.id}`;
  const notSaved = useNotSaved();

  const values = useMemo(() => ({ ...toValues(document), ...edits }), [document, edits]);
  const patch = useMemo(() => changedFields(document, values), [document, values]);
  const dirty = Object.keys(patch).length > 0;
  if (stored !== latest && !dirty) {
    setStored(latest);
    // Touched, but as they were stored: over the new document they would be changes.
    setEdits({});
    setErrors({});
  }

  /** Tells the others, without taking it for a change that was made elsewhere. */
  const emitting = useRef(false);
  const emit = (payload: AppEvents["documentsChanged"]) => {
    emitting.current = true;
    appEvents.emit("documentsChanged", payload);
    emitting.current = false;
  };
  const reading = useLatestRequest();
  /** Nobody asked for it, so nobody is told when it fails, and the page stays as it is. */
  const readAgain = () =>
    void reading.run(async ({ signal, isCurrent }) => {
      const answer = await api.get<DocumentDetail>(path, { signal }).catch(() => null);
      if (answer && isCurrent()) onNews(answer);
    });
  // Also with unsaved changes: the file may be another one, and the rest is wanted after Discard.
  useAppEvent("documentsChanged", ({ ids, deleted }) => {
    if (!emitting.current && !deleted && ids?.includes(document.id)) readAgain();
  });
  // An AI tool that has done its work tells nobody.
  useOnReturn(() => {
    if (!dirty) readAgain();
  });
  /** An answer to a change is newer than any read that is still on its way. */
  const take = (answer: DocumentDetail) => {
    reading.cancel();
    onNews(answer);
    emit({ ids: [answer.id] });
  };

  const set = useCallback<DocumentForm["set"]>((field, value) => {
    setEdits((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }, []);

  const discard = useCallback(() => {
    setEdits({});
    setErrors({});
  }, []);

  /** `say` is called with the answer, once it is on screen. */
  const send = async (body: DocumentPatch, say: (saved: DocumentDetail) => void) => {
    setSaving(true);
    try {
      const saved = await api.patch<DocumentDetail>(path, body);
      // It may have been carried out, but the next user is not to hear of it.
      if (sessionSignal.aborted) return null;
      discard();
      take(saved);
      say(saved);
      return saved;
    } catch (err) {
      if (sessionSignal.aborted) return null;
      const refused = err instanceof ApiError && err.code === "validation_error";
      const { byField, rest } = serverErrors(refused ? err.fields : undefined);
      setErrors(byField);
      if (rest) notify.apiError(err);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (saving || !dirty) return;
    const problems = Object.entries(validate(patch, values));
    if (problems.length > 0) {
      setErrors(Object.fromEntries(problems.map(([field, code]) => [field, problemText(code, t)])));
      return;
    }
    await send(patch, () => notify.success(t("form.saved")));
  };

  const finish = async () => {
    if (saving || dirty) return null;
    return send({ remove_inbox_tags: true }, (saved) => {
      const { text, left } = doneText(document.tags, saved);
      if (left) notify.success(text);
      else notify.info(text);
    });
  };

  const analyseAgain = async (tag: number) => {
    if (saving || dirty) return;
    setSaving(true);
    let before: DocumentDetail;
    try {
      // The page may be open for hours, and a list built on its tags would remove what was added since.
      before = await api.get<DocumentDetail>(path);
    } catch (err) {
      setSaving(false);
      if (sessionSignal.aborted) return;
      notSaved(document.title, err);
      if (isGone(err)) emit({ ids: [document.id], deleted: true });
      return;
    }
    if (sessionSignal.aborted || before.tags.includes(tag)) {
      setSaving(false);
      // Somebody else was faster: nothing to send, but this page and the list are behind.
      if (!sessionSignal.aborted) take(before);
      return;
    }
    // With the tags above it, which Paperless-ngx adds as well.
    const tags = tree.change(before.tags, { add: [tag] });
    await send({ tags }, () => notify.success(t("done.analysisAsked")));
  };

  return { document, values, errors, dirty, saving, set, save, finish, analyseAgain, discard };
}
