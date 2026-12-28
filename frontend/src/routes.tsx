import { lazy, Suspense } from "react";
import { Navigate, Outlet, type RouteObject } from "react-router";
import CrashScreen from "@/components/CrashScreen";
import LoadingState from "@/components/LoadingState";
import RequireAuth from "@/features/auth/RequireAuth";
import SignOnReturn from "@/features/auth/SignOnReturn";
import AppLayout from "@/layouts/AppLayout";

const LoginPage = lazy(() => import("@/features/auth/LoginPage"));
const DocumentsLayout = lazy(() => import("@/features/documents/DocumentsLayout"));
const DocumentDetailPage = lazy(() => import("@/features/document-detail/DocumentDetailPage"));
const ManagePage = lazy(() => import("@/features/manage/ManagePage"));
const SettingsPage = lazy(() => import("@/features/settings/SettingsPage"));
const NotFoundPage = lazy(() => import("@/features/NotFoundPage"));

/** The app's routes. A data router, so pages can use `useBlocker`. */
export const routes: RouteObject[] = [
  {
    element: (
      <Suspense fallback={<LoadingState />}>
        <Outlet />
      </Suspense>
    ),
    errorElement: <CrashScreen />,
    children: [
      { path: "/login", element: <LoginPage /> },
      { path: "/sign-on", element: <SignOnReturn /> },
      {
        element: (
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        ),
        children: [
          { index: true, element: <Navigate to="/documents" replace /> },
          {
            path: "/documents",
            element: <DocumentsLayout />,
            children: [{ path: ":id", element: <DocumentDetailPage /> }],
          },
          { path: "/manage/:tab?", element: <ManagePage /> },
          { path: "/settings", element: <SettingsPage /> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
