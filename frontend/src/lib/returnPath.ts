/** Where the user was heading before they had to sign in. */

const MAX_LENGTH = 2048;

/**
 * Reduce an arbitrary string (the `next` query parameter) to a same-origin
 * relative path, or `null`. Never navigate to a value that did not come out of
 * this function: `next` is written by whoever made the link.
 */
export function safeReturnPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > MAX_LENGTH) return null;
  // Rooted relative paths only: no scheme, no `//host`. Browsers read a
  // backslash as a slash, and drop control characters.
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;

  let url: URL;
  try {
    url = new URL(raw, window.location.origin);
  } catch {
    return null;
  }
  if (url.origin !== window.location.origin) return null;
  // `/x/..//host` only becomes `//host` once the dots are resolved.
  if (url.pathname.startsWith("//")) return null;
  if (url.pathname === "/" || url.pathname === "/login") return null;
  return url.pathname + url.search + url.hash;
}

/**
 * The address that leads through a sign-on in front of the app and back to
 * `path`. From the sign-in page, back to where the user was heading.
 */
export function signOnPath(path: string): string {
  const url = new URL(path, window.location.origin);
  const to = safeReturnPath(url.pathname === "/login" ? url.searchParams.get("next") : path);
  return to ? `/sign-on?to=${encodeURIComponent(to)}` : "/sign-on";
}

/** The sign-in URL that returns to `path` afterwards. */
export function loginPath(path: string | null): string {
  const next = safeReturnPath(path);
  return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
}
