import fs from "node:fs";
import path from "node:path";
import { ApiError } from "@/api/client";
import i18n from "@/i18n";
import common from "@/i18n/locales/en/common.json";
import { GATEWAY_ERROR_CODES } from "@/types";
import { apiErrorMessage } from "./apiErrorMessage";

const message = (err: unknown) => apiErrorMessage(err, i18n.t);

it("knows the codes the gateway documents", () => {
  // The backend's `test_error_codes.py` holds the same table against the code.
  const doc = fs.readFileSync(path.resolve(process.cwd(), "../dev/ARCHITECTURE.md"), "utf-8");
  const documented = [...doc.matchAll(/^\| \d{3} \| `(\w+)` \|/gm)].map((match) => match[1]);
  expect([...GATEWAY_ERROR_CODES].sort()).toEqual([...new Set(documented)].sort());
});

it("has words for every code, and none for others", () => {
  const ownWords = [
    "network_error",
    "http_error",
    "sign_on_required",
    "validation_error_details",
    "unexpected",
  ];
  expect(Object.keys(common.errors).sort()).toEqual([...GATEWAY_ERROR_CODES, ...ownWords].sort());
});

it.each([...GATEWAY_ERROR_CODES, "network_error", "sign_on_required"])("explains %s", (code) => {
  expect(message(new ApiError(400, code, "RAW"))).not.toMatch(/RAW|errors\./);
});

it("adds what the server said about the fields", () => {
  const err = new ApiError(400, "validation_error", "RAW", { name: ["Already exists."] });
  expect(message(err)).toBe("The server refused these values: Already exists.");
});

it("fills in what the gateway sends for the sentence", () => {
  const params = { required: "3.5", version: "3.4.2" };
  expect(message(new ApiError(502, "paperless_too_old", "RAW", undefined, params))).toBe(
    "This app needs Paperless-ngx 3.5 or later. This server has version 3.4.2.",
  );
});

it("falls back to the server's message, the status, or a general sentence", () => {
  expect(message(new ApiError(400, "brand_new", "Said so"))).toBe("Said so");
  expect(message(new ApiError(504, "http_error", "HTTP 504"))).toContain("504");
  expect(message(new Error("boom"))).toBe(i18n.t("errors.unexpected"));
});
