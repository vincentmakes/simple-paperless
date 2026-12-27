import { ApiError } from "@/api/client";
import i18n from "@/i18n";
import { apiErrorMessage } from "./apiErrorMessage";

const message = (err: unknown) => apiErrorMessage(err, i18n.t);

it.each([
  "validation_error", "not_authenticated", "invalid_credentials", "mfa_required", "csrf_failed",
  "permission_denied", "not_found", "file_too_large", "invalid_request", "rate_limited",
  "paperless_unreachable", "paperless_error", "network_error",
])("has words for %s", (code) => {
  expect(message(new ApiError(400, code, "RAW"))).not.toMatch(/RAW|errors\./);
});

it("adds what the server said about the fields", () => {
  const err = new ApiError(400, "validation_error", "RAW", { name: ["Already exists."] });
  expect(message(err)).toBe("The server refused these values: Already exists.");
});

it("falls back to the server's message, the status, or a general sentence", () => {
  expect(message(new ApiError(400, "brand_new", "Said so"))).toBe("Said so");
  expect(message(new ApiError(504, "http_error", "HTTP 504"))).toContain("504");
  expect(message(new Error("boom"))).toBe(i18n.t("errors.unexpected"));
});
