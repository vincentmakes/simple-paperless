import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import { Suspense, useState } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import ErrorBoundary from "@/components/ErrorBoundary";
import AuthProvider from "@/hooks/AuthProvider";
import NotifyProvider from "@/hooks/NotifyProvider";
import ThemeModeProvider from "@/hooks/ThemeModeProvider";
import SignOnNotice from "./features/auth/SignOnNotice";
import UpdateNotice from "./pwa/UpdateNotice";
import { routes } from "./routes";

/**
 * While the texts of a language other than English load. `LoadingState` cannot stand in here: its
 * own label is one of those texts, so it would wait as well and leave the page blank.
 */
const languageLoading = (
  <Box sx={{ display: "grid", placeItems: "center", height: "100dvh" }}>
    <CircularProgress size={32} aria-hidden />
  </Box>
);

export default function App() {
  const [router] = useState(() => createBrowserRouter(routes));
  return (
    <ThemeModeProvider>
      <Suspense fallback={languageLoading}>
        <ErrorBoundary>
          <NotifyProvider>
            <UpdateNotice />
            <SignOnNotice />
            <AuthProvider>
              <RouterProvider router={router} />
            </AuthProvider>
          </NotifyProvider>
        </ErrorBoundary>
      </Suspense>
    </ThemeModeProvider>
  );
}
