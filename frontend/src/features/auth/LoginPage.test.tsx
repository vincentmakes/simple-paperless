import { screen, waitFor } from "@testing-library/react";
import { ApiError } from "@/api/client";
import { SessionNotKeptError, type AuthValue } from "@/hooks/useAuth";
import { renderRoutes } from "@/test/render";
import LoginPage from "./LoginPage";

const refuse = (code: string, status = 401) => new ApiError(status, code, "x");

function setup(auth: Partial<AuthValue> = {}, route = "/login") {
  const login = vi.fn<AuthValue["login"]>(async () => {});
  const view = renderRoutes(
    [
      { path: "/login", element: <LoginPage /> },
      { path: "*", element: <p>inside</p> },
    ],
    { route, auth: { status: "signedOut", bootstrap: null, login, ...auth } },
  );
  return { login, ...view };
}
const submit = () => screen.getByRole("button", { name: "Sign in" });

it("signs in with username and password on Enter", async () => {
  const { user, login } = setup();
  expect(screen.getByLabelText("Username")).toHaveAttribute("autocomplete", "username");
  expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "current-password");
  await user.type(screen.getByLabelText("Username"), "alex");
  await user.type(screen.getByLabelText("Password"), " pw {Enter}");
  expect(login).toHaveBeenCalledWith({ username: "alex", password: " pw " });
});

it("is headed by the logo with the app's name", () => {
  setup();
  expect(screen.getByRole("heading", { level: 1, name: "Simple Paperless" })).toBeInTheDocument();
});

it("points out empty fields instead of asking the server", async () => {
  const { user, login } = setup();
  expect(screen.queryByText("Fill in this field.")).not.toBeInTheDocument();
  await user.click(submit());
  expect(screen.getAllByText("Fill in this field.")).toHaveLength(2);
  expect(login).not.toHaveBeenCalled();
});

it("shows and hides the password", async () => {
  const { user } = setup();
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
  await user.click(screen.getByRole("button", { name: "Show Password" }));
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
  await user.click(screen.getByRole("button", { name: "Hide Password" }));
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
});

it("asks for the one-time code when the account needs it", async () => {
  const { user, login } = setup();
  login.mockRejectedValue(refuse("mfa_required"));
  await user.type(screen.getByLabelText("Username"), "mfa");
  await user.type(screen.getByLabelText("Password"), "mfa{Enter}");
  const code = await screen.findByLabelText("One-time code");
  expect(code).toHaveFocus();
  expect(code).toHaveAttribute("autocomplete", "one-time-code");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  await user.type(code, "000000{Enter}");
  expect(login).toHaveBeenLastCalledWith({ username: "mfa", password: "mfa", code: "000000" });
  expect(await screen.findByRole("alert")).toHaveTextContent("That code was not accepted");
  expect(code).toHaveValue("");

  await user.type(screen.getByLabelText("Username"), "2");
  expect(screen.queryByLabelText("One-time code")).not.toBeInTheDocument();
});

it("signs in with a token", async () => {
  const { user, login } = setup();
  await user.click(screen.getByRole("button", { name: "Use an API token instead" }));
  expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
  login.mockRejectedValueOnce(refuse("invalid_credentials"));
  await user.type(screen.getByLabelText("API token"), " abc {Enter}");
  expect(login).toHaveBeenCalledWith({ token: "abc" });
  expect(await screen.findByRole("alert")).toHaveTextContent("did not accept this token");
  await user.click(screen.getByRole("button", { name: "Use username and password instead" }));
  expect(screen.getByLabelText("Username")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it.each([
  ["invalid_credentials", 401, "The username or password is wrong."],
  ["rate_limited", 429, "Too many attempts."],
  ["paperless_unreachable", 502, "The Paperless-ngx server is not answering."],
])("explains %s and stays usable", async (code, status, text) => {
  const { user, login } = setup();
  login.mockRejectedValueOnce(refuse(code, status));
  await user.type(screen.getByLabelText("Username"), "alex");
  await user.type(screen.getByLabelText("Password"), "x{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  expect(submit()).toBeEnabled();
});

it.each([
  [false, "opened over plain http"],
  [true, "refused the session cookie"],
])("says why the browser did not keep the session (secure context: %s)", async (secure, text) => {
  vi.stubGlobal("isSecureContext", secure);
  // Whoever was thrown out before must not read that their session expired.
  const { user, login } = setup({ signedOutReason: "expired" });
  login.mockRejectedValueOnce(new SessionNotKeptError());
  await user.type(screen.getByLabelText("Username"), "alex");
  await user.type(screen.getByLabelText("Password"), "x{Enter}");
  expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(submit()).toBeEnabled();
  expect(login).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});

it("cannot be sent twice while signing in", async () => {
  const { user, login } = setup();
  login.mockReturnValue(new Promise(() => {}));
  await user.type(screen.getByLabelText("Username"), "alex");
  await user.type(screen.getByLabelText("Password"), "x{Enter}");
  expect(await screen.findByRole("button", { name: /Signing in/ })).toBeDisabled();
  await user.type(screen.getByLabelText("Password"), "{Enter}");
  expect(login).toHaveBeenCalledTimes(1);
});

it("says that the session ended", () => {
  setup({ signedOutReason: "expired" });
  expect(screen.getByRole("alert")).toHaveTextContent("Your session has ended");
});

it.each([
  ["/login?next=%2Fdocuments%2F4%3Fq%3Dx", "/documents/4?q=x"],
  ["/login?next=https%3A%2F%2Fevil.example", "/documents"],
  ["/login?next=%2F%2Fevil.example", "/documents"],
  ["/login", "/documents"],
])("goes from %s to %s once signed in", async (route, target) => {
  const { router } = setup({ status: "signedIn" }, route);
  await waitFor(() => {
    const { pathname, search } = router.state.location;
    expect(pathname + search).toBe(target);
  });
});

describe("the demo's build", () => {
  beforeEach(() => void vi.stubEnv("VITE_DEMO_ACCOUNTS", "true"));
  afterEach(() => void vi.unstubAllEnvs());

  it("has an account filled in that signs in at once, and names the others", async () => {
    const { user, login } = setup();
    expect(screen.getByLabelText("Username")).toHaveValue("demo");
    expect(screen.getByLabelText("Password")).toHaveValue("demo");
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("demo with invented documents");
    expect(note).toHaveTextContent("reader / reader");
    expect(note).toHaveTextContent("mfa / mfa");
    expect(note).toHaveTextContent("123456");
    await user.click(submit());
    expect(login).toHaveBeenCalledWith({ username: "demo", password: "demo" });
  });

  it("lets another account be typed instead", async () => {
    const { user, login } = setup();
    for (const label of ["Username", "Password"]) {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), "reader");
    }
    await user.click(submit());
    expect(login).toHaveBeenCalledWith({ username: "reader", password: "reader" });
  });

  it("does not fill in a token", async () => {
    const { user, login } = setup();
    await user.click(screen.getByRole("button", { name: "Use an API token instead" }));
    expect(screen.getByLabelText("API token")).toHaveValue("");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    await user.click(submit());
    expect(login).not.toHaveBeenCalled();
  });
});

it.each([undefined, "", "false"])("fills in nothing in an ordinary build (flag: %s)", (flag) => {
  vi.stubEnv("VITE_DEMO_ACCOUNTS", flag);
  setup();
  expect(screen.getByLabelText("Username")).toHaveValue("");
  expect(screen.getByLabelText("Password")).toHaveValue("");
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
  vi.unstubAllEnvs();
});
