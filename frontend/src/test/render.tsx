import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { vi } from "vitest";
import NotifyProvider from "@/hooks/NotifyProvider";
import ThemeModeProvider from "@/hooks/ThemeModeProvider";
import { AuthContext, type AuthValue } from "@/hooks/useAuth";
import { ReferenceDataContext, type ReferenceDataValue } from "@/hooks/useReferenceData";
import type { Bootstrap, ReferenceLists } from "@/types";
import { makeBootstrap } from "./fixtures";

export function makeAuth(overrides: Partial<AuthValue> = {}): AuthValue {
  const bootstrap = overrides.bootstrap === undefined ? makeBootstrap() : overrides.bootstrap;
  return {
    status: "signedIn",
    bootstrap,
    error: null,
    signedOutReason: null,
    sessionSignal: new AbortController().signal,
    login: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    announceSignIn: vi.fn(),
    retry: vi.fn(),
    can: (permission) => bootstrap?.permissions.includes(permission) ?? false,
    ...overrides,
  };
}

export function makeReferenceData(
  lists: Partial<ReferenceLists> = {},
  overrides: Partial<ReferenceDataValue> = {},
): ReferenceDataValue {
  const { tags = [], correspondents = [], documentTypes = [], storagePaths = [] } = lists;
  const byId = {
    tags: new Map(tags.map((x) => [x.id, x])),
    correspondents: new Map(correspondents.map((x) => [x.id, x])),
    documentTypes: new Map(documentTypes.map((x) => [x.id, x])),
    storagePaths: new Map(storagePaths.map((x) => [x.id, x])),
  };
  return {
    tags,
    correspondents,
    documentTypes,
    storagePaths,
    byId,
    loading: false,
    error: null,
    refresh: vi.fn(async () => null),
    refreshIfStale: vi.fn(),
    statusOf: (kind, id) =>
      byId[kind].has(id) ? "known" : overrides.loading ? "pending" : "missing",
    lookUp: vi.fn(),
    ...overrides,
  };
}

export interface RenderOptions {
  /** Address to start at. Default `/`. */
  route?: string;
  /** Path pattern `ui` is mounted at, for `useParams`. Default: any address. */
  path?: string;
  bootstrap?: Partial<Bootstrap>;
  auth?: Partial<AuthValue>;
  reference?: Partial<ReferenceLists>;
  referenceData?: ReferenceDataValue;
}

export function Providers({
  children,
  auth = makeAuth(),
  referenceData = makeReferenceData(),
}: {
  children: ReactNode;
  auth?: AuthValue;
  referenceData?: ReferenceDataValue;
}) {
  return (
    <ThemeModeProvider>
      <NotifyProvider>
        <AuthContext.Provider value={auth}>
          <ReferenceDataContext.Provider value={referenceData}>
            {children}
          </ReferenceDataContext.Provider>
        </AuthContext.Provider>
      </NotifyProvider>
    </ThemeModeProvider>
  );
}

/** Render routes with a signed-in user and fixed reference data around them. */
export function renderRoutes(routes: RouteObject[], options: RenderOptions = {}) {
  const auth = makeAuth({
    bootstrap: makeBootstrap(options.bootstrap),
    ...options.auth,
  });
  const referenceData = options.referenceData ?? makeReferenceData(options.reference);
  const router = createMemoryRouter(routes, { initialEntries: [options.route ?? "/"] });
  const view = render(
    <Providers auth={auth} referenceData={referenceData}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { ...view, user: userEvent.setup(), router, auth, referenceData };
}

export function renderWithProviders(ui: ReactElement, options: RenderOptions = {}) {
  return renderRoutes([{ path: options.path ?? "*", element: ui }], options);
}
