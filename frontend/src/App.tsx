import { useState } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import ErrorBoundary from "@/components/ErrorBoundary";
import AuthProvider from "@/hooks/AuthProvider";
import NotifyProvider from "@/hooks/NotifyProvider";
import ThemeModeProvider from "@/hooks/ThemeModeProvider";
import SignOnNotice from "./features/auth/SignOnNotice";
import UpdateNotice from "./pwa/UpdateNotice";
import { routes } from "./routes";

export default function App() {
  const [router] = useState(() => createBrowserRouter(routes));
  return (
    <ThemeModeProvider>
      <ErrorBoundary>
        <NotifyProvider>
          <UpdateNotice />
          <SignOnNotice />
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </NotifyProvider>
      </ErrorBoundary>
    </ThemeModeProvider>
  );
}
