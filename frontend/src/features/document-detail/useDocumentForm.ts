import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import { useNotify } from "@/hooks/useNotify";
import { appEvents } from "@/lib/appEvents";
import type { DocumentDetail } from "@/types";
import {
  changedFields,
  MAX_TITLE_LENGTH,
  serverErrors,
  toValues,
  validate,
  type DocumentField,
  type DocumentValues,
} from "./documentForm";

type Errors = Partial<Record<DocumentField, string>>;

export interface DocumentForm {
  values: DocumentValues;
  errors: Errors;
  dirty: boolean;
  saving: boolean;
  set: <K extends DocumentField>(field: K, value: DocumentValues[K]) => void;
  save: () => Promise<void>;
  discard: () => void;
}

/** The unsaved edits of one document. `onSaved` receives the server's answer. */
export function useDocumentForm(
  document: DocumentDetail,
  onSaved: (document: DocumentDetail) => void,
): DocumentForm {
  const { t } = useTranslation("detail");
  const notify = useNotify();
  /** Only what the user touched; everything else follows the document. */
  const [edits, setEdits] = useState<Partial<DocumentValues>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const values = useMemo(() => ({ ...toValues(document), ...edits }), [document, edits]);
  const patch = useMemo(() => changedFields(document, values), [document, values]);
  const dirty = Object.keys(patch).length > 0;

  const set = useCallback<DocumentForm["set"]>((field, value) => {
    setEdits((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }, []);

  const discard = useCallback(() => {
    setEdits({});
    setErrors({});
  }, []);

  const save = async () => {
    if (saving || !dirty) return;
    const text = {
      titleRequired: t("form.titleRequired"),
      titleTooLong: t("form.titleTooLong", { max: MAX_TITLE_LENGTH }),
      createdRequired: t("form.createdRequired"),
      asnInvalid: t("form.asnInvalid"),
    };
    const problems = Object.entries(validate(patch, values));
    if (problems.length > 0) {
      setErrors(Object.fromEntries(problems.map(([field, code]) => [field, text[code]])));
      return;
    }
    setSaving(true);
    try {
      const saved = await api.patch<DocumentDetail>(`/documents/${document.id}`, patch);
      discard();
      onSaved(saved);
      appEvents.emit("documentsChanged", { ids: [saved.id] });
      notify.success(t("form.saved"));
    } catch (err) {
      const refused = err instanceof ApiError && err.code === "validation_error";
      const { byField, rest } = serverErrors(refused ? err.fields : undefined);
      setErrors(byField);
      if (rest) notify.apiError(err);
    } finally {
      setSaving(false);
    }
  };

  return { values, errors, dirty, saving, set, save, discard };
}
