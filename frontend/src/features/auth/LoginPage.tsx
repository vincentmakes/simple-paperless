import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useSearchParams } from "react-router";
import { ApiError } from "@/api/client";
import LoadingState from "@/components/LoadingState";
import LogoWithName from "@/components/LogoWithName";
import { SessionNotKeptError, useAuth } from "@/hooks/useAuth";
import { usePageTitle } from "@/hooks/usePageTitle";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { safeReturnPath } from "@/lib/returnPath";
import type { LoginRequest } from "@/types";
import DemoNotice from "./DemoNotice";
import SecretField from "./SecretField";

export default function LoginPage() {
  const { t } = useTranslation("auth");
  const { status, signedOutReason } = useAuth();
  const [params] = useSearchParams();
  usePageTitle(t("title"));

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
  const { login } = useAuth();
  // Set while building, so that an ordinary build does not contain what depends on it.
  const demo = import.meta.env.VITE_DEMO_ACCOUNTS === "true";
  const [method, setMethod] = useState<"password" | "token">("password");
  const [username, setUsername] = useState(demo ? "demo" : "");
  const [password, setPassword] = useState(demo ? "demo" : "");
  const [code, setCode] = useState("");
  const [codeNeeded, setCodeNeeded] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  /** Empty fields are only pointed out once someone tried to submit. */
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const describe = (err: unknown): string | null => {
    if (err instanceof SessionNotKeptError) {
      // Browsers count https and localhost as secure; elsewhere they drop the cookie.
      return window.isSecureContext ? t("errors.cookieBlocked") : t("errors.cookieNeedsHttps");
    }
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
    setBusy(true);
    setError(null);
    try {
      await login(credentials);
    } catch (err) {
      setError(describe(err));
      if (err instanceof ApiError && err.code === "mfa_required") {
        setCodeNeeded(true);
        setCode("");
        setAttempted(false);
      }
      setBusy(false);
    }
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
        {error ? (
          <Alert severity="error">{error}</Alert>
        ) : (
          expired && <Alert severity="info">{t("sessionEnded")}</Alert>
        )}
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
          loading={busy}
          loadingPosition="start"
        >
          {busy ? t("submitting") : t("submit")}
        </Button>
        <Button
          size="small"
          disabled={busy}
          onClick={() => {
            reset();
            setMethod(byToken ? "password" : "token");
          }}
        >
          {byToken ? t("usePassword") : t("useToken")}
        </Button>
      </Stack>
    </Box>
  );
}
