import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, onSessionEnded } from "@/api/client";
import type { Bootstrap, LoginRequest, Permission } from "@/types";
import { AuthContext, SessionNotKeptError, type AuthValue } from "./useAuth";

type AuthState = Pick<AuthValue, "status" | "bootstrap" | "error" | "signedOutReason">;

const LOADING: AuthState = {
  status: "loading",
  bootstrap: null,
  error: null,
  signedOutReason: null,
};
const signedOut = (signedOutReason: AuthState["signedOutReason"]): AuthState => ({
  ...LOADING,
  status: "signedOut",
  signedOutReason,
});
const signedIn = (bootstrap: Bootstrap): AuthState => ({
  ...LOADING,
  status: "signedIn",
  bootstrap,
});

let inflight: Promise<Bootstrap> | null = null;

/** One bootstrap call at a time, shared by everyone who asks meanwhile. */
function fetchBootstrap(): Promise<Bootstrap> {
  inflight ??= api.get<Bootstrap>("/bootstrap").finally(() => {
    inflight = null;
  });
  return inflight;
}

const isUnauthorized = (err: unknown) => err instanceof ApiError && err.status === 401;

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(LOADING);
  // A sign-in or sign-out supersedes a session check still in flight.
  const generation = useRef(0);

  const check = useCallback(async () => {
    const mine = ++generation.current;
    setState(LOADING);
    let next: AuthState;
    try {
      next = signedIn(await fetchBootstrap());
    } catch (err) {
      next = isUnauthorized(err)
        ? signedOut(null)
        : { ...LOADING, status: "error", error: err as Error };
    }
    if (mine === generation.current) setState(next);
  }, []);

  useEffect(() => {
    void check();
    return () => {
      generation.current += 1;
    };
  }, [check]);

  useEffect(
    () =>
      onSessionEnded(() =>
        setState((current) => (current.status === "signedIn" ? signedOut("expired") : current)),
      ),
    [],
  );

  const login = useCallback(async (credentials: LoginRequest) => {
    await api.post("/auth/login", credentials);
    // A browser drops a Secure cookie that came over plain http, and says
    // nothing. Only a call that needs the session shows whether there is one.
    // Not `fetchBootstrap`: a check from before the sign-in may be in flight.
    const bootstrap = await api.get<Bootstrap>("/bootstrap").catch((err: unknown) => {
      throw isUnauthorized(err) ? new SessionNotKeptError() : err;
    });
    generation.current += 1;
    setState(signedIn(bootstrap));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch (err) {
      if (!isUnauthorized(err)) throw err;
    }
    generation.current += 1;
    setState(signedOut("signedOut"));
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      ...state,
      login,
      logout,
      retry: () => void check(),
      can: (permission: Permission) => state.bootstrap?.permissions.includes(permission) ?? false,
    }),
    [state, login, logout, check],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
