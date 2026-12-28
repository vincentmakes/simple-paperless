import { render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { ApiError } from "@/api/client";
import { useBootstrap, type AuthValue } from "@/hooks/useAuth";
import { makeBootstrap } from "@/test/fixtures";
import { makeAuth, Providers, renderRoutes } from "@/test/render";
import RequireAuth from "./RequireAuth";

const setup = (auth: Partial<AuthValue>) =>
  renderRoutes(
    [
      { path: "/login", element: <p>login</p> },
      { path: "*", element: <RequireAuth><p>secret</p></RequireAuth> },
    ],
    { route: "/documents/4?q=x", auth },
  );

it("shows its children to a signed-in user", () => {
  setup({});
  expect(screen.getByText("secret")).toBeInTheDocument();
});

it("carries nothing over from one user to the next, also when no sign-out is in between", () => {
  function Page() {
    const { user } = useBootstrap();
    const [loadedFor] = useState(user.username);
    return <p>documents of {loadedFor}</p>;
  }
  const router = createMemoryRouter([{ path: "*", element: <RequireAuth><Page /></RequireAuth> }]);
  const signedInAs = (id: number, username: string) => (
    <Providers auth={makeAuth({ bootstrap: makeBootstrap({ user: { id, username, display_name: username, is_superuser: false } }) })}>
      <RouterProvider router={router} />
    </Providers>
  );
  const { rerender } = render(signedInAs(3, "alex"));
  expect(screen.getByText("documents of alex")).toBeInTheDocument();
  rerender(signedInAs(8, "kim"));
  expect(screen.getByText("documents of kim")).toBeInTheDocument();
});

it("shows neither the page nor the sign-in while it does not know", () => {
  setup({ status: "loading", bootstrap: null });
  expect(screen.getByRole("status")).toBeInTheDocument();
  expect(screen.queryByText(/secret|login/)).not.toBeInTheDocument();
});

it.each([
  [null, "/login?next=%2Fdocuments%2F4%3Fq%3Dx"],
  ["expired", "/login?next=%2Fdocuments%2F4%3Fq%3Dx"],
  ["signedOut", "/login"],
] as const)("sends a visitor signed out as %s to %s", async (signedOutReason, target) => {
  const { router } = setup({ status: "signedOut", bootstrap: null, signedOutReason });
  expect(await screen.findByText("login")).toBeInTheDocument();
  await waitFor(() =>
    expect(router.state.location.pathname + router.state.location.search).toBe(target),
  );
});

it("offers to try again when the session could not be checked", async () => {
  const { user, auth } = setup({
    status: "error",
    bootstrap: null,
    error: new ApiError(502, "paperless_unreachable", "x"),
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Paperless-ngx server is not answering");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(auth.retry).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("link", { name: "Sign in again" })).toHaveAttribute(
    "href",
    "/login?next=%2Fdocuments%2F4%3Fq%3Dx",
  );
});

it("says what a server that is too old would need, and lets go of the session", async () => {
  const params = { required: "3.5", version: "3.4.2" };
  const { user, auth } = setup({
    status: "error",
    bootstrap: null,
    error: new ApiError(502, "paperless_too_old", "x", undefined, params),
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "This app needs Paperless-ngx 3.5 or later. This server has version 3.4.2.",
  );
  await user.click(screen.getByRole("button", { name: "Sign out" }));
  expect(auth.logout).toHaveBeenCalledTimes(1);
});
