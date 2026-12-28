import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation } from "react-router";
import { ApiError } from "@/api/client";
import ErrorState from "@/components/ErrorState";
import LoadingState from "@/components/LoadingState";
import { useAuth } from "@/hooks/useAuth";
import { useSignOut } from "@/hooks/useSignOut";
import { loginPath } from "@/lib/returnPath";

/** Shows its children to a signed-in user; anyone else goes to sign in. */
export default function RequireAuth({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { status, bootstrap, error, retry, signedOutReason } = useAuth();
  const signOut = useSignOut();
  const location = useLocation();
  const here = location.pathname + location.search + location.hash;

  switch (status) {
    case "signedIn":
      // Whatever the way from one user to another: nothing on the page is carried over.
      return <Fragment key={bootstrap?.user.id}>{children}</Fragment>;
    case "loading":
      return (
        <Box sx={{ height: "100dvh" }}>
          <LoadingState />
        </Box>
      );
    case "error":
      return (
        <Box sx={{ height: "100dvh" }}>
          <ErrorState
            error={error}
            onRetry={retry}
            action={
              // The session itself is fine there, and would be tried again for ever.
              error instanceof ApiError && error.code === "paperless_too_old" ? (
                <Button onClick={() => void signOut()}>{t("userMenu.signOut")}</Button>
              ) : (
                <Button component={Link} to={loginPath(here)}>
                  {t("actions.signInAgain")}
                </Button>
              )
            }
          />
        </Box>
      );
    case "signedOut":
      // Someone who signed out on purpose is not sent back to where they were.
      return <Navigate to={loginPath(signedOutReason === "signedOut" ? null : here)} replace />;
  }
}
