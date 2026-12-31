import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, onSessionEnded } from "@/api/client";
import { openSessionChannel, type SessionChannel } from "@/lib/sessionChannel";
import type { Bootstrap, LoginRequest, Permission } from "@/types";
import { AuthContext, SessionNotKeptError, type AuthValue } from "./useAuth";

type AuthState = Pick<
  AuthValue,
  "status" | "bootstrap" | "error" | "signedOutReason" | "sessionSignal"
>;

const noSession = new AbortController();
noSession.abort();

const LOADING: AuthState = {
  status: "loading",
  bootstrap: null,
  error: null,
  signedOutReason: null,
  sessionSignal: noSession.signal,
};
const signedOut = (signedOutReason: AuthState["signedOutReason"]): AuthState => ({
  ...LOADING,
  status: "signedOut",
  signedOutReason,
});
/** `show` gives it the signal of its own session. */
const signedIn = (bootstrap: Bootstrap): AuthState => ({
  ...LOADING,
  status: "signedIn",
  bootstrap,
});

let inflight: Promise<Bootstrap> | null = null;

/**
 * One bootstrap call at a time, shared by everyone who asks meanwhile. `fresh` asks again all the
 * same: the session has changed, and the answer on its way may be about the one before.
 */
function fetchBootstrap(fresh = false): Promise<Bootstrap> {
  if (inflight && !fresh) return inflight;
  const request = api.get<Bootstrap>("/bootstrap").finally(() => {
    if (inflight === request) inflight = null;
  });
  inflight = request;
  return request;
}

const isUnauthorized = (err: unknown) => err instanceof ApiError && err.status === 401;

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(LOADING);
  // A sign-in or sign-out supersedes a session check still in flight.
  const generation = useRef(0);
  // What the state is by now, for what comes from outside of React.
  const latest = useRef<AuthState>(LOADING);
  const session = useRef(noSession);
  const show = useCallback((next: AuthState) => {
    // Here and not when the page goes: an answer can arrive in between, and the next request go out.
    session.current.abort();
    session.current = next.status === "signedIn" ? new AbortController() : noSession;
    latest.current = { ...next, sessionSignal: session.current.signal };
    setState(latest.current);
  }, []);
  /** To the other tabs. Only for what happened in this one, never for what it was told. */
  const channel = useRef<SessionChannel | null>(null);

  /** `meanwhile` is shown until the answer is there, and goes on when there is no session. */
  const check = useCallback(
    async ({ meanwhile = LOADING, fresh = false } = {}) => {
      const mine = ++generation.current;
      show(meanwhile);
      let next: AuthState;
      try {
        next = signedIn(await fetchBootstrap(fresh));
      } catch (err) {
        if (!isUnauthorized(err)) next = { ...LOADING, status: "error", error: err as Error };
        else next = meanwhile.status === "signedOut" ? meanwhile : signedOut(null);
      }
      if (mine === generation.current) show(next);
    },
    [show],
  );

  useEffect(() => {
    void check();
    return () => {
      generation.current += 1;
    };
  }, [check]);

  useEffect(
    () =>
      onSessionEnded(() => {
        if (latest.current.status !== "signedIn") return;
        show(signedOut("expired"));
        channel.current?.announce({ type: "signedOut", reason: "expired" });
      }),
    [show],
  );

  useEffect(() => {
    const opened = openSessionChannel((message) => {
      const { status, bootstrap } = latest.current;
      if (message.type === "signedOut") {
        // Also when signed out already: it may be about to pick up a session that is over by now.
        generation.current += 1;
        if (status !== "signedOut") show(signedOut(message.reason));
        return;
      }
      if (bootstrap?.user.id === message.userId) return;
      // Another user has taken over: first the way out, as after signing out here. It takes down
      // the page with all it has loaded, and leaves an address that says what was searched for.
      // A sign-in page stays as it is until there is an answer.
      const meanwhile =
        status === "signedIn"
          ? signedOut("signedOut")
          : status === "signedOut"
            ? latest.current
            : LOADING;
      void check({ meanwhile, fresh: true });
    });
    channel.current = opened;
    return () => {
      channel.current = null;
      opened.close();
    };
  }, [check, show]);

  const announceSignIn = useCallback(() => {
    const { bootstrap } = latest.current;
    if (bootstrap) channel.current?.announce({ type: "signedIn", userId: bootstrap.user.id });
  }, []);

  const login = useCallback(async (credentials: LoginRequest) => {
    await api.post("/auth/login", credentials);
    // A browser drops a Secure cookie that came over plain http, and says
    // nothing. Only a call that needs the session shows whether there is one.
    // Not `fetchBootstrap`: a check from before the sign-in may be in flight.
    const bootstrap = await api.get<Bootstrap>("/bootstrap").catch((err: unknown) => {
      throw isUnauthorized(err) ? new SessionNotKeptError() : err;
    });
    generation.current += 1;
    show(signedIn(bootstrap));
    announceSignIn();
  }, [show, announceSignIn]);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch (err) {
      if (!isUnauthorized(err)) throw err;
    }
    generation.current += 1;
    show(signedOut("signedOut"));
    channel.current?.announce({ type: "signedOut", reason: "signedOut" });
  }, [show]);

  const value = useMemo<AuthValue>(
    () => ({
      ...state,
      login,
      logout,
      announceSignIn,
      retry: () => void check(),
      can: (permission: Permission) => state.bootstrap?.permissions.includes(permission) ?? false,
    }),
    [state, login, logout, announceSignIn, check],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
