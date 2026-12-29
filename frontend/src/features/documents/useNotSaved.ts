import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/api/client";
import { useNotify } from "@/hooks/useNotify";
import { apiErrorMessage } from "@/lib/apiErrorMessage";

/** Says that a change of a document failed, with its title: the user may be at another one by now. */
export function useNotSaved(): (title: string, err: unknown) => void {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  return useCallback(
    (title, err) => {
      if (err instanceof ApiError && err.code === "not_authenticated") return;
      notify.error(t("preview.notSaved", { title, reason: apiErrorMessage(err, t) }));
    },
    [notify, t],
  );
}
