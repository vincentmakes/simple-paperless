/**
 * Tells the other tabs of this browser that the session has ended or begun. They share the
 * cookie, so a sign-in or sign-out in one is one in all of them, and a tab that does not know
 * would go on showing the documents of someone who has left.
 */

export type SignOutReason = "expired" | "signedOut";

/** Never more than an id or a reason: nothing about the user, nothing from a document. */
export type SessionMessage =
  | { type: "signedOut"; reason: SignOutReason }
  | { type: "signedIn"; userId: number };

export interface SessionChannel {
  /** Reaches every other tab, and never the one that says it. */
  announce: (message: SessionMessage) => void;
  close: () => void;
}

const CHANNEL_NAME = "simplepaperless.session";

/** The message, or `null` for anything else: a tab can run an older or newer version of the app. */
function readMessage(data: unknown): SessionMessage | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, userId, reason } = data as Record<string, unknown>;
  // Without a reason that is known, it is the one that does not lead back to where the user was.
  if (type === "signedOut") return { type, reason: reason === "expired" ? reason : "signedOut" };
  if (type === "signedIn" && Number.isSafeInteger(userId)) return { type, userId: userId as number };
  return null;
}

/**
 * Listen and announce through one and the same channel object: it is the one a browser leaves
 * out when it delivers what was sent through it. In a browser without channels nothing happens,
 * and a tab learns of the end of the session when it next asks the gateway.
 */
export function openSessionChannel(onMessage: (message: SessionMessage) => void): SessionChannel {
  if (typeof BroadcastChannel === "undefined") return { announce: () => {}, close: () => {} };
  const channel = new BroadcastChannel(CHANNEL_NAME);
  let open = true;
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    const message = readMessage(data);
    if (message) onMessage(message);
  };
  return {
    announce: (message) => {
      // A sign-out can be answered after the app is gone, and a closed channel throws.
      if (open) channel.postMessage(message);
    },
    close: () => {
      open = false;
      channel.close();
    },
  };
}
