import { encodeMultipart } from "@/lib/multipart";
import {
  dropStagedBody,
  isNativeShell,
  STAGED_BODY_HEADER,
  stageBody,
  StagingRefusedError,
} from "@/lib/nativeShell";
import type { ApiErrorCode, FieldErrors } from "@/types";
import { CLIENT_HEADERS } from "./clientHeaders";

const BASE = "/api/v1";

/** Calls whose 401 is an answer to handle in place, not the end of a session. */
const SESSION_PROBES = new Set(["/auth/login", "/bootstrap"]);

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | (string & {});
  readonly fields?: FieldErrors;
  /** Values for the sentence that goes with the code. */
  readonly params?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    fields?: FieldErrors,
    params?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.params = params;
  }
}

/**
 * True for a request cancelled through an AbortSignal. A superseded request is
 * not an error and is never shown. Matches on `name` so it also holds for
 * errors created in another realm.
 */
export function isAbortError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError";
}

// ── Session end ──────────────────────────────────────────────────────────

const sessionListeners = new Set<() => void>();

/** Called when the gateway no longer accepts the session. Returns an unsubscribe. */
export function onSessionEnded(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

// ── A sign-on in front ───────────────────────────────────────────────────

const signOnListeners = new Set<() => void>();

/** The last answer that says something about it came from the sign-on, not from the gateway. */
let signOnExpired = false;

/**
 * Called when a sign-on in front of the app has started to answer in its place:
 * once, and again only after the gateway has answered in between. Something may
 * ask every few seconds, and the user has said "not now". Returns an unsubscribe.
 */
export function onSignOnRequired(listener: () => void): () => void {
  signOnListeners.add(listener);
  return () => signOnListeners.delete(listener);
}

/**
 * True for the answers of an authenticating proxy whose own session has run
 * out: a redirect to its login page, or the login page itself. The gateway gives
 * neither. A 401 without the gateway's body is no sign of it: a proxy that puts
 * its own error pages in place of the gateway's sends the same.
 */
function isFromSignOn(response: Response): boolean {
  if (response.type === "opaqueredirect") return true;
  return response.ok && /^text\/html\b/i.test(response.headers.get("Content-Type") ?? "");
}

// ── Error parsing ────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The `detail` of the gateway's own error body, or `undefined` for any other body. */
function gatewayDetail(body: string): (Record<string, unknown> & { code: string }) | undefined {
  const parsed = parseBody(body);
  const detail = isRecord(parsed) ? parsed.detail : undefined;
  return isRecord(detail) && typeof detail.code === "string"
    ? { ...detail, code: detail.code }
    : undefined;
}

/** Build the error for a failed response, whatever its body looks like. */
function toApiError(status: number, body: string): ApiError {
  const detail = gatewayDetail(body);
  if (detail) {
    const message = typeof detail.message === "string" ? detail.message : `HTTP ${status}`;
    return new ApiError(
      status,
      detail.code,
      message,
      isRecord(detail.fields) ? (detail.fields as FieldErrors) : undefined,
      isRecord(detail.params) ? (detail.params as Record<string, string>) : undefined,
    );
  }
  // Not the gateway's own body, e.g. a reverse proxy's error page. Its size
  // limit is the one case worth naming.
  const code: ApiErrorCode = status === 413 ? "file_too_large" : "http_error";
  return new ApiError(status, code, `HTTP ${status}`);
}

function fail(path: string, status: number, body: string): never {
  const error = toApiError(status, body);
  if (error.code === "not_authenticated" && !SESSION_PROBES.has(path)) {
    for (const listener of [...sessionListeners]) listener();
  }
  throw error;
}

function readSuccess<T>(status: number, body: string): T {
  if (status === 204 || body === "") return undefined as T;
  const parsed = parseBody(body);
  if (parsed === undefined) {
    throw new ApiError(status, "http_error", "The answer was not JSON");
  }
  return parsed as T;
}

const networkError = () => new ApiError(0, "network_error", "The server did not answer");

// ── Requests ─────────────────────────────────────────────────────────────

export interface RequestOptions {
  signal?: AbortSignal;
}

async function request<T>(
  method: string,
  path: string,
  body: unknown,
  { signal }: RequestOptions = {},
): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      credentials: "same-origin",
      // The gateway says so too, but its header may not survive what stands in front of it.
      cache: "no-store",
      // The gateway redirects nothing that is fetched: its one redirect, at the end of a single
      // sign-on, is navigated to. A sign-on in front does, to another origin,
      // where following it could only fail like a dead connection.
      redirect: "manual",
      headers: {
        ...CLIENT_HEADERS,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    text = response.status === 204 ? "" : await response.text();
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw networkError();
  }
  if (isFromSignOn(response)) {
    const isNews = !signOnExpired;
    signOnExpired = true;
    if (isNews) for (const listener of [...signOnListeners]) listener();
    throw new ApiError(response.status, "sign_on_required", "The sign-on in front has expired");
  }
  // The error page of a proxy says nothing about the sign-on.
  if (response.ok || gatewayDetail(text)) signOnExpired = false;
  if (!response.ok) fail(path, response.status, text);
  return readSuccess<T>(response.status, text);
}

export interface UploadOptions extends RequestOptions {
  /** Share of the body sent so far, 0 to 1. Never called in the native app, where nobody knows it. */
  onProgress?: (fraction: number) => void;
}

/** POST over XMLHttpRequest: `fetch` reports no upload progress. */
function send<T>(
  path: string,
  body: FormData | null,
  headers: Record<string, string>,
  { onProgress, signal }: UploadOptions,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const aborted = () => new DOMException("The upload was cancelled", "AbortError");
    if (signal?.aborted) {
      reject(aborted());
      return;
    }
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort);

    xhr.open("POST", `${BASE}${path}`);
    const all = { ...CLIENT_HEADERS, Accept: "application/json", ...headers };
    for (const [name, value] of Object.entries(all)) xhr.setRequestHeader(name, value);
    if (onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
      };
    }
    xhr.onload = () => {
      try {
        if (xhr.status < 200 || xhr.status >= 300) fail(path, xhr.status, xhr.responseText);
        resolve(readSuccess<T>(xhr.status, xhr.responseText));
      } catch (err) {
        reject(err);
      }
    };
    xhr.onerror = () => reject(networkError());
    xhr.onabort = () => reject(aborted());
    xhr.onloadend = () => signal?.removeEventListener("abort", onAbort);
    xhr.send(body);
  });
}

/**
 * The same request where WebKit would drop the files from its body: the app gets the body first, and the
 * request only names it. The gateway sees no difference.
 */
async function sendStaged<T>(
  path: string,
  form: FormData,
  { signal }: RequestOptions,
): Promise<T> {
  const { body, contentType } = encodeMultipart(form);
  let id: string;
  try {
    id = await stageBody(body, { signal });
  } catch (err) {
    if (isAbortError(err)) throw err;
    if (err instanceof StagingRefusedError) fail(path, err.status, err.body);
    throw networkError();
  }
  const headers = { "Content-Type": contentType, [STAGED_BODY_HEADER]: id };
  try {
    return await send<T>(path, null, headers, { signal });
  } catch (err) {
    // The request may have ended before the app took the body for it.
    dropStagedBody(id);
    throw err;
  }
}

/** Multipart POST with a file. */
function upload<T>(path: string, form: FormData, options: UploadOptions = {}): Promise<T> {
  return isNativeShell() ? sendStaged<T>(path, form, options) : send<T>(path, form, {}, options);
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>("GET", path, undefined, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("POST", path, body, options),
  put: <T>(path: string, body: unknown, options?: RequestOptions) =>
    request<T>("PUT", path, body, options),
  patch: <T>(path: string, body: unknown, options?: RequestOptions) =>
    request<T>("PATCH", path, body, options),
  delete: <T = void>(path: string, options?: RequestOptions) =>
    request<T>("DELETE", path, undefined, options),
  upload,
};

/** Same-origin URL of a file route, for `<img src>`, links and downloads. */
export function fileUrl(path: string): string {
  return `${BASE}${path}`;
}
