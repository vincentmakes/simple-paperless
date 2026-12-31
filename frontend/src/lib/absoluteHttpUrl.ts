/**
 * An address on another site that the page may leave for, or `null`: absolute, and http or https.
 * A `javascript:` address would run in this page. Navigate to what comes out, not to what went in.
 */
export function absoluteHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
