import { createContext, useContext } from "react";
import type { ApiError } from "@/api/client";
import type { SignOutReason } from "@/lib/sessionChannel";
import type { Bootstrap, LoginRequest, Permission } from "@/types";

/** `error`: the session could not be checked, so it is unknown, not absent. */
export type AuthStatus = "loading" | "error" | "signedOut" | "signedIn";

/** The credentials were right, but the browser did not keep the session cookie. */
export class SessionNotKeptError extends Error {
  constructor() {
    super("The browser did not keep the session cookie");
    this.name = "SessionNotKeptError";
  }
}

export interface AuthValue {
  status: AuthStatus;
  /** Set exactly while `status` is `signedIn`. */
  bootstrap: Bootstrap | null;
  /** Why the check failed, while `status` is `error`. */
  error: ApiError | Error | null;
  /** Why there is no session; null when there was none to begin with. */
  signedOutReason: SignOutReason | null;
  /**
   * Aborted at the moment this session ends or another user takes over, and from the start while
   * nobody is signed in. For work of several requests that goes on when its page is left: the next
   * request would be sent as whoever is signed in by then.
   */
  sessionSignal: AbortSignal;
  /**
   * Rejects with an `ApiError` when the credentials are refused, and with a
   * `SessionNotKeptError` when they were accepted in vain.
   */
  login: (credentials: LoginRequest) => Promise<void>;
  /** Rejects when the gateway could not be told: the session still exists. */
  logout: () => Promise<void>;
  /**
   * Tells the other tabs of a sign-in that came by navigation, where `login` was never called.
   * Does nothing unless signed in.
   */
  announceSignIn: () => void;
  /** Check the session again after an `error`. */
  retry: () => void;
  can: (permission: Permission) => boolean;
}

export const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth needs an AuthProvider");
  return value;
}

/** The session's bootstrap object, for components behind the sign-in. */
export function useBootstrap(): Bootstrap {
  const { bootstrap } = useAuth();
  if (!bootstrap) throw new Error("useBootstrap needs a signed-in session");
  return bootstrap;
}
