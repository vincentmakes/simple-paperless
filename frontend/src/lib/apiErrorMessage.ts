import type { TFunction } from "i18next";
import { ApiError } from "@/api/client";

/**
 * The sentence to show for a failed call: translated by the error's code, with
 * the server's own field messages for refused input, and the server's message
 * when the code is one we have no words for.
 */
export function apiErrorMessage(err: unknown, t: TFunction): string {
  if (!(err instanceof ApiError)) return t("common:errors.unexpected");
  if (err.code === "http_error") return t("common:errors.http_error", { status: err.status });
  const details = Object.values(err.fields ?? {}).flat().filter(Boolean);
  if (details.length > 0) {
    return t("common:errors.validation_error_details", { details: details.join(" ") });
  }
  return t(`common:errors.${err.code}`, { ...err.params, defaultValue: err.message });
}
