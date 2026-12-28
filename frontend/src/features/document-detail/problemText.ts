import type { TFunction } from "i18next";
import { MAX_TITLE_LENGTH, type FormProblem } from "./documentForm";

/** What to say at the field, wherever a document is edited. */
export function problemText(problem: FormProblem, t: TFunction): string {
  switch (problem) {
    case "titleRequired":
      return t("detail:form.titleRequired");
    case "titleTooLong":
      return t("detail:form.titleTooLong", { max: MAX_TITLE_LENGTH });
    case "createdRequired":
      return t("detail:form.createdRequired");
    case "asnInvalid":
      return t("detail:form.asnInvalid");
  }
}
