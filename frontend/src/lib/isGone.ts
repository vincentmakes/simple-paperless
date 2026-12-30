import { ApiError } from "@/api/client";

/** The server does not have it, or no longer. */
export const isGone = (err: unknown): boolean => err instanceof ApiError && err.status === 404;
