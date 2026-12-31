import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { api, ApiError } from "@/api/client";
import { SessionNotKeptError, type AuthValue } from "@/hooks/useAuth";
import { makeAuth, Providers, renderRoutes } from "@/test/render";
import LoginPage from "./LoginPage";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
const get = vi.mocked(api.get);
const post = vi.mocked(api.post);

beforeEach(() => {
  get.mockReset().mockResolvedValue({ provider: null });
  post.mockReset();
});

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

describe("single sign-on", () => {
  const PROVIDER_URL = "https://idp.example/authorize?state=s";
  const assign = vi.fn();
  beforeEach(() => {
    assign.mockReset();
    get.mockResolvedValue({ provider: { name: "Fake SSO" } });
    post.mockResolvedValue({ url: PROVIDER_URL });
    vi.stubGlobal("location", { origin: "http://localhost", assign });
  });
  afterEach(() => void vi.unstubAllGlobals());

  const ssoButton = () => screen.findByRole("button", { name: "Sign in with Fake SSO" });
  const noButton = () =>
    expect(screen.queryByRole("button", { name: /Sign in with/ })).not.toBeInTheDocument();

  it("is offered under the provider's name", async () => {
    setup();
    expect(await ssoButton()).toBeEnabled();
    expect(screen.getByText("or")).toBeInTheDocument();
    expect(get.mock.calls.map(([path]) => path)).toEqual(["/auth/sso"]);
  });

  it("is not there before the answer, nor when there is no provider", async () => {
    let answer = (_: unknown) => {};
    get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    setup();
    noButton();
    await act(async () => answer({ provider: null }));
    noButton();
    expect(screen.queryByText("or")).not.toBeInTheDocument();
  });

  it("is left out without a word when the question fails", async () => {
    let fail = (_: unknown) => {};
    get.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    setup();
    await act(async () => fail(refuse("paperless_unreachable", 502)));
    noButton();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each(["signedIn", "loading", "error"] as const)("is not asked for while %s", (status) => {
    setup({ status });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    ["/login", {}],
    ["/login?next=%2Fdocuments%2F4%3Fq%3Dx", { next: "/documents/4?q=x" }],
    ["/login?next=https%3A%2F%2Fevil.example", {}],
    ["/login?next=%2F%2Fevil.example", {}],
  ])("leaves %s for the provider with %j", async (route, body) => {
    const { user, login } = setup({}, route);
    await user.click(await ssoButton());
    await waitFor(() => expect(assign.mock.calls).toEqual([[PROVIDER_URL]]));
    expect(post.mock.calls).toEqual([["/auth/sso/start", body]]);
    expect(login).not.toHaveBeenCalled();
    // The page is leaving: nothing can be started any more.
    expect(screen.getByRole("button", { name: /Sign in with Fake SSO/ })).toBeDisabled();
    expect(submit()).toBeDisabled();
  });

  it("can be used again when the browser brings the page back as it was left", async () => {
    const { user } = setup();
    await user.click(await ssoButton());
    await waitFor(() => expect(assign).toHaveBeenCalled());
    const back = Object.assign(new Event("pageshow"), { persisted: true });
    act(() => void window.dispatchEvent(back));
    expect(await ssoButton()).toBeEnabled();
    expect(submit()).toBeEnabled();
  });

  it.each(["javascript:alert(1)", "/documents", ""])("does not go to %j", async (url) => {
    post.mockResolvedValue({ url });
    const { user } = setup();
    await user.click(await ssoButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("The sign-in did not work.");
    expect(assign).not.toHaveBeenCalled();
    expect(await ssoButton()).toBeEnabled();
  });

  it("explains a start that failed and frees the buttons", async () => {
    post.mockRejectedValue(refuse("sso_unavailable", 502));
    const { user } = setup();
    await user.click(await ssoButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Single sign-on is not available right now.",
    );
    expect(assign).not.toHaveBeenCalled();
    expect(await ssoButton()).toBeEnabled();
    expect(submit()).toBeEnabled();
  });

  it("leaves Enter and the password to the form, and waits for it", async () => {
    const { user, login } = setup();
    login.mockReturnValue(new Promise(() => {}));
    await ssoButton();
    await user.type(screen.getByLabelText("Username"), "alex");
    await user.type(screen.getByLabelText("Password"), "pw{Enter}");
    expect(login).toHaveBeenCalledWith({ username: "alex", password: "pw" });
    expect(post).not.toHaveBeenCalled();
    expect(await ssoButton()).toBeDisabled();
  });

  it.each([
    ["cancelled", "The sign-in was cancelled."],
    ["no_account", "Paperless-ngx has no account for this sign-in."],
    ["code_needed", "Use your username, password and code instead, or an API token."],
    ["misconfigured", "Single sign-on is not set up completely for this app"],
    ["failed", "The sign-in did not work."],
    ["something_new", "The sign-in did not work."],
    ["", "The sign-in did not work."],
  ])("says how it ended: %j", async (result, text) => {
    // One message at a time, and the one about this attempt.
    setup({ signedOutReason: "expired" }, `/login?sso=${result}`);
    await ssoButton();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
  });

  it.each([
    [true, "took too long or was started in another browser"],
    [false, "The sign-in could not be completed. This page was opened over plain http"],
  ])("says why it has to be started again (secure context: %s)", async (secure, text) => {
    vi.stubGlobal("isSecureContext", secure);
    setup({}, "/login?sso=expired");
    await ssoButton();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
  });

  it("drops the message with the next attempt, and keeps the way back", async () => {
    const { user, login, router } = setup({}, "/login?sso=failed&next=%2Fmanage");
    login.mockReturnValue(new Promise(() => {}));
    await user.type(screen.getByLabelText("Username"), "alex");
    await user.type(screen.getByLabelText("Password"), "pw{Enter}");
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(router.state.location.search).toBe("?next=%2Fmanage");
  });

  it("drops the message when it is started again", async () => {
    const { user, router } = setup({}, "/login?sso=expired&next=%2Fmanage");
    await user.click(await ssoButton());
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(router.state.location.search).toBe("?next=%2Fmanage");
    expect(post).toHaveBeenCalledWith("/auth/sso/start", { next: "/manage" });
  });

  it.each([
    [false, "opened over plain http"],
    [true, "refused the session cookie"],
  ])("says why nobody is signed in after all (secure context: %s)", async (secure, text) => {
    vi.stubGlobal("isSecureContext", secure);
    const { auth } = setup({}, "/login?sso=done");
    await ssoButton();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(auth.announceSignIn).not.toHaveBeenCalled();
  });

  it("goes on to where the user was heading, and tells the other tabs once", async () => {
    const { router, auth } = setup({ status: "signedIn" }, "/login?sso=done&next=%2Fmanage");
    await waitFor(() => expect(router.state.location.pathname).toBe("/manage"));
    expect(auth.announceSignIn).toHaveBeenCalledTimes(1);
  });

  it("tells the other tabs of nothing it did not do itself", async () => {
    const { router, auth } = setup({ status: "signedIn" }, "/login?next=%2Fmanage");
    await waitFor(() => expect(router.state.location.pathname).toBe("/manage"));
    expect(auth.announceSignIn).not.toHaveBeenCalled();
  });
});

it("does not pass on a session it was told of after a sign-on in vain", async () => {
  const announceSignIn = vi.fn();
  const page = (status: AuthValue["status"]) => (
    <Providers auth={makeAuth({ status, announceSignIn })}>
      <MemoryRouter initialEntries={["/login?sso=done"]}>
        <LoginPage />
      </MemoryRouter>
    </Providers>
  );
  const { rerender } = render(page("loading"));
  rerender(page("signedOut"));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  rerender(page("signedIn"));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(announceSignIn).not.toHaveBeenCalled();
});
