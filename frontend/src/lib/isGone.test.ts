import { ApiError } from "@/api/client";
import { isGone } from "./isGone";

it("is a 404 of the gateway and nothing else", () => {
  expect(isGone(new ApiError(404, "not_found", "x"))).toBe(true);
  expect(isGone(new ApiError(403, "permission_denied", "x"))).toBe(false);
  expect(isGone(new Error("404"))).toBe(false);
  expect(isGone({ status: 404 })).toBe(false);
  expect(isGone(null)).toBe(false);
});
