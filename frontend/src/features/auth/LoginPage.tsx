import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useSearchParams } from "react-router";
import { api, ApiError } from "@/api/client";
import LoadingState from "@/components/LoadingState";
import LogoWithName from "@/components/LogoWithName";
import { useApiQuery } from "@/hooks/useApiQuery";
import { SessionNotKeptError, useAuth } from "@/hooks/useAuth";
import { usePageTitle } from "@/hooks/usePageTitle";
import { absoluteHttpUrl } from "@/lib/absoluteHttpUrl";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { safeReturnPath } from "@/lib/returnPath";
import type { LoginRequest, SsoInfo, SsoStart } from "@/types";
import DemoNotice from "./DemoNotice";
import SecretField from "./SecretField";

export default function LoginPage() {
  const { t } = useTranslation("auth");
  const { status, signedOutReason, announceSignIn } = useAuth();
  const [params] = useSearchParams();
  usePageTitle(t("title"));

  // Once, and only for the session this page arrived with: when it turned out signed out, a later
  // session is one that `login` announces or that another tab has told of.
  const arrivedSignedIn = useRef(params.get("sso") === "done");
  useEffect(() => {
    if (!arrivedSignedIn.current || (status !== "signedIn" && status !== "signedOut")) return;
    arrivedSignedIn.current = false;
    if (status === "signedIn") announceSignIn();
  }, [status, announceSignIn]);

  if (status === "signedIn") {
    return <Navigate to={safeReturnPath(params.get("next")) ?? "/documents"} replace />;
  }

  return (
    <Box
      component="main"
      sx={(theme) => {
        const tint = (opacity: number) => alpha(theme.palette.primary.main, opacity);
        const strong = theme.palette.mode === "dark" ? 0.2 : 0.16;
        return {
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          p: 2,
          backgroundImage: [
            `radial-gradient(60rem 40rem at 12% -10%, ${tint(strong)}, transparent 70%)`,
            `radial-gradient(50rem 36rem at 100% 110%, ${tint(strong * 0.8)}, transparent 70%)`,
            `radial-gradient(${tint(0.14)} 1px, transparent 1px)`,
          ].join(", "),
          backgroundSize: "auto, auto, 24px 24px",
        };
      }}
    >
      {status === "loading" ? (
        <LoadingState />
      ) : (
        <Card sx={{ width: "100%", maxWidth: 420, p: { xs: 3, sm: 4 }, boxShadow: 3 }}>
          <Stack alignItems="center" sx={{ mb: 3, textAlign: "center" }}>
            <Box component="h1" sx={{ m: 0 }}>
              <LogoWithName height={72} />
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              {t("subtitle")}
            </Typography>
          </Stack>
          <LoginForm expired={signedOutReason === "expired"} />
        </Card>
      )}
    </Box>
  );
}

function LoginForm({ expired }: { expired: boolean }) {
  const { t } = useTranslation("auth");
  const { login, status } = useAuth();
  const [params, setParams] = useSearchParams();
  // No answer, no button: the other ways to sign in do not depend on it.
  const { data: sso } = useApiQuery<SsoInfo>(status === "signedOut" ? "/auth/sso" : null);
  // Set while building, so that an ordinary build does not contain what depends on it.
  const demo = import.meta.env.VITE_DEMO_ACCOUNTS === "true";
  const [method, setMethod] = useState<"password" | "token">("password");
  const [username, setUsername] = useState(demo ? "demo" : "");
  const [password, setPassword] = useState(demo ? "demo" : "");
  const [code, setCode] = useState("");
  const [codeNeeded, setCodeNeeded] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"form" | "sso" | null>(null);
  /** Empty fields are only pointed out once someone tried to submit. */
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Back from the identity provider, a browser can show this page as it was left: busy.
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(null);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const byToken = method === "token";
  const missing = {
    token: byToken && token.trim() === "",
    username: !byToken && username.trim() === "",
    password: !byToken && password === "",
    code: !byToken && codeNeeded && code.trim() === "",
  };
  const validation = (field: keyof typeof missing, hint?: string) =>
    attempted && missing[field]
      ? { error: true, helperText: t("errors.required") }
      : { helperText: hint };

  // Browsers count https and localhost as secure; elsewhere they drop the cookie.
  const cookieLost = () =>
    window.isSecureContext ? t("errors.cookieBlocked") : t("errors.cookieNeedsHttps");

  /** How a single sign-on ended, as the gateway wrote it into the address. */
  const ssoResult = (): { severity: "info" | "error"; text: string } | null => {
    switch (params.get("sso")) {
      case null:
        return null;
      case "done":
        return status === "signedOut" ? { severity: "error", text: cookieLost() } : null;
      case "cancelled":
        return { severity: "info", text: t("sso.errors.cancelled") };
      case "expired":
        // Over plain http the browser may have dropped the gateway's cookie for this sign-on, which
        // looks the same to the gateway. Starting again would then only lead back here.
        return {
          severity: "error",
          text: window.isSecureContext
            ? t("sso.errors.expired")
            : t("sso.errors.expiredPlainHttp"),
        };
      case "no_account":
        return { severity: "error", text: t("sso.errors.noAccount") };
      case "code_needed":
        return { severity: "error", text: t("sso.errors.codeNeeded") };
      case "misconfigured":
        return { severity: "error", text: t("sso.errors.misconfigured") };
      default:
        return { severity: "error", text: t("sso.errors.failed") };
    }
  };
  const notice =
    (error !== null ? { severity: "error" as const, text: error } : ssoResult()) ??
    (expired ? { severity: "info" as const, text: t("sessionEnded") } : null);

  /** A new attempt: what the one before came to is out of date. */
  const begin = (way: "form" | "sso") => {
    setBusy(way);
    setError(null);
    if (!params.has("sso")) return;
    const rest = new URLSearchParams(params);
    rest.delete("sso");
    setParams(rest, { replace: true });
  };

  const describe = (err: unknown): string | null => {
    if (err instanceof SessionNotKeptError) return cookieLost();
    if (err instanceof ApiError && err.code === "mfa_required" && !byToken) {
      // The first refusal only asks for the code; one after a code rejects it.
      return codeNeeded ? t("errors.codeRejected") : null;
    }
    if (err instanceof ApiError && err.code === "invalid_credentials" && byToken) {
      return t("errors.tokenRejected");
    }
    return apiErrorMessage(err, t);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (Object.values(missing).some(Boolean)) {
      setAttempted(true);
      return;
    }
    const credentials: LoginRequest = byToken
      ? { token: token.trim() }
      : { username: username.trim(), password, ...(codeNeeded && { code: code.trim() }) };
    begin("form");
    try {
      await login(credentials);
    } catch (err) {
      setError(describe(err));
      if (err instanceof ApiError && err.code === "mfa_required") {
        setCodeNeeded(true);
        setCode("");
        setAttempted(false);
      }
      setBusy(null);
    }
  };

  const startSso = async () => {
    if (busy) return;
    begin("sso");
    const next = safeReturnPath(params.get("next"));
    try {
      const { url } = await api.post<SsoStart>("/auth/sso/start", next ? { next } : {});
      const target = absoluteHttpUrl(url);
      if (target) {
        // Stays busy: the page is leaving.
        window.location.assign(target);
        return;
      }
      setError(t("sso.errors.failed"));
    } catch (err) {
      setError(apiErrorMessage(err, t));
    }
    setBusy(null);
  };

  /** Another account or way in starts over: the old code and error are moot. */
  const reset = () => {
    setCodeNeeded(false);
    setCode("");
    setError(null);
    setAttempted(false);
  };

  return (
    <Box component="form" onSubmit={(event: FormEvent) => void submit(event)} noValidate>
      <Stack spacing={2.5}>
        {notice && <Alert severity={notice.severity}>{notice.text}</Alert>}
        {demo && !byToken && <DemoNotice />}
        {byToken ? (
          <SecretField
            key="token"
            fullWidth
            autoFocus
            name="token"
            label={t("token")}
            {...validation("token", t("tokenHint"))}
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
        ) : (
          <>
            <TextField
              fullWidth
              autoFocus
              name="username"
              label={t("username")}
              {...validation("username")}
              autoComplete="username"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                if (codeNeeded) reset();
              }}
              slotProps={{
                htmlInput: { autoCapitalize: "none", autoCorrect: "off", spellCheck: false },
              }}
            />
            <SecretField
              key="password"
              fullWidth
              name="password"
              label={t("password")}
              {...validation("password")}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {codeNeeded && (
              <TextField
                fullWidth
                autoFocus
                name="code"
                label={t("code")}
                {...validation("code", t("codeHint"))}
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                slotProps={{ htmlInput: { inputMode: "numeric" } }}
              />
            )}
          </>
        )}
        <Button
          type="submit"
          variant="contained"
          size="large"
          fullWidth
          disabled={busy !== null}
          loading={busy === "form"}
          loadingPosition="start"
        >
          {busy === "form" ? t("submitting") : t("submit")}
        </Button>
        <Button
          size="small"
          disabled={busy !== null}
          onClick={() => {
            reset();
            setMethod(byToken ? "password" : "token");
          }}
        >
          {byToken ? t("usePassword") : t("useToken")}
        </Button>
        {sso?.provider && (
          <>
            <Divider>
              <Typography variant="body2" color="text.secondary">
                {t("sso.or")}
              </Typography>
            </Divider>
            <Button
              variant="outlined"
              size="large"
              fullWidth
              disabled={busy !== null}
              loading={busy === "sso"}
              loadingPosition="start"
              onClick={() => void startSso()}
            >
              {t("sso.button", { name: sso.provider.name })}
            </Button>
          </>
        )}
      </Stack>
    </Box>
  );
}
