import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { api, ApiError } from "@/api/client";
import LoginPage from "@/features/auth/LoginPage";
import RequireAuth from "@/features/auth/RequireAuth";
import AppLayout from "@/layouts/AppLayout";
import { makeBootstrap, READ_ONLY } from "@/test/fixtures";
import AuthProvider from "./AuthProvider";
import NotifyProvider from "./NotifyProvider";
import ThemeModeProvider from "./ThemeModeProvider";
import { SessionNotKeptError, useAuth, useBootstrap } from "./useAuth";
import { useNotify } from "./useNotify";

const session = vi.hoisted(() => ({ end: () => {} }));
vi.mock("@/api/client", async (original) => ({
  ...(await (await import("@/test/apiMock")).mockClient(original)),
  onSessionEnded: (listener: () => void) => {
    session.end = listener;
    return () => {};
  },
}));
const get = vi.mocked(api.get);
const post = vi.mocked(api.post);

const mount = () => renderHook(() => useAuth(), { wrapper: AuthProvider });
const unauthenticated = new ApiError(401, "not_authenticated", "x");

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});

it("boots into the session with a single call, StrictMode included", async () => {
  get.mockResolvedValue(makeBootstrap({ permissions: READ_ONLY }));
  const { result } = renderHook(() => useAuth(), {
    wrapper: ({ children }) => (
      <StrictMode>
        <AuthProvider>{children}</AuthProvider>
      </StrictMode>
    ),
  });
  expect(result.current.status).toBe("loading");
  await waitFor(() => expect(result.current.status).toBe("signedIn"));
  expect(get).toHaveBeenCalledTimes(1);
  expect(result.current.bootstrap?.user.username).toBe("alex");
  expect(result.current.can("view_tag")).toBe(true);
  expect(result.current.can("add_tag")).toBe(false);
});

it("signs in and out", async () => {
  get.mockRejectedValue(unauthenticated);
  const { result } = mount();
  await waitFor(() => expect(result.current.status).toBe("signedOut"));
  expect(result.current.signedOutReason).toBeNull();
  expect(result.current.can("view_document")).toBe(false);

  post.mockResolvedValueOnce(makeBootstrap());
  get.mockClear().mockResolvedValueOnce(makeBootstrap());
  await act(() => result.current.login({ username: "alex", password: "p" }));
  expect(post).toHaveBeenCalledWith("/auth/login", { username: "alex", password: "p" });
  expect(get.mock.calls).toEqual([["/bootstrap"]]);
  expect(result.current.status).toBe("signedIn");

  post.mockResolvedValueOnce(undefined);
  await act(() => result.current.logout());
  expect(result.current).toMatchObject({ status: "signedOut", signedOutReason: "signedOut", bootstrap: null });
});

it("is not signed in before the browser has shown that it kept the session", async () => {
  get.mockRejectedValueOnce(unauthenticated);
  const { result } = mount();
  await waitFor(() => expect(result.current.status).toBe("signedOut"));
  let confirm = (_: unknown) => {};
  get.mockReturnValueOnce(new Promise((resolve) => (confirm = resolve)));
  post.mockResolvedValueOnce(makeBootstrap());
  let done = Promise.resolve();
  await act(async () => void (done = result.current.login({ token: "t" })));
  expect(get).toHaveBeenCalledTimes(2);
  expect(result.current.status).toBe("signedOut");
  await act(async () => {
    confirm(makeBootstrap());
    await done;
  });
  expect(result.current.status).toBe("signedIn");
});

it("stays signed out, and not as expired, when the browser dropped the cookie", async () => {
  get.mockRejectedValue(unauthenticated);
  const { result } = mount();
  await waitFor(() => expect(result.current.status).toBe("signedOut"));
  post.mockResolvedValueOnce(makeBootstrap());
  await act(() =>
    expect(result.current.login({ token: "t" })).rejects.toBeInstanceOf(SessionNotKeptError),
  );
  expect(get).toHaveBeenCalledTimes(2);
  expect(result.current).toMatchObject({ status: "signedOut", signedOutReason: null });
});

it("does not blame the cookie when the server is gone after the sign-in", async () => {
  get.mockRejectedValueOnce(unauthenticated);
  const { result } = mount();
  await waitFor(() => expect(result.current.status).toBe("signedOut"));
  post.mockResolvedValueOnce(makeBootstrap());
  get.mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"));
  await act(() =>
    expect(result.current.login({ token: "t" })).rejects.toMatchObject({ code: "paperless_unreachable" }),
  );
  expect(result.current.status).toBe("signedOut");
});

it("passes a refused sign-in on", async () => {
  get.mockRejectedValue(unauthenticated);
  const { result } = mount();
  await waitFor(() => expect(result.current.status).toBe("signedOut"));
  post.mockRejectedValueOnce(new ApiError(401, "invalid_credentials", "x"));
  await expect(result.current.login({ token: "t" })).rejects.toMatchObject({ code: "invalid_credentials" });
  expect(result.current.status).toBe("signedOut");
});

it("does not take an unreachable server for a missing session", async () => {
  get.mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"));
  const { result } = mount();
  await waitFor(() => expect(result.current.status).toBe("error"));
  expect(result.current.error).toMatchObject({ code: "paperless_unreachable" });
  get.mockResolvedValueOnce(makeBootstrap());
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.status).toBe("signedIn"));
});

it("ends the session when the gateway stops accepting it", async () => {
  get.mockResolvedValue(makeBootstrap());
  const { result } = mount();
  await waitFor(() => expect(result.current.status).toBe("signedIn"));
  act(() => session.end());
  expect(result.current).toMatchObject({ status: "signedOut", signedOutReason: "expired" });
});

it("has a signal for each session, aborted at once when that ends", async () => {
  get.mockResolvedValue(makeBootstrap());
  const { result } = mount();
  expect(result.current.sessionSignal.aborted).toBe(true);
  await waitFor(() => expect(result.current.status).toBe("signedIn"));
  const first = result.current.sessionSignal;
  expect(first.aborted).toBe(false);
  act(() => {
    session.end();
    // Before React has drawn anything.
    expect(first.aborted).toBe(true);
  });
  expect(result.current.sessionSignal.aborted).toBe(true);
  post.mockResolvedValueOnce(makeBootstrap());
  await act(() => result.current.login({ token: "t" }));
  expect(result.current.sessionSignal.aborted).toBe(false);
  expect(first.aborted).toBe(true);
});

it("stays signed in when the sign-out did not reach the gateway", async () => {
  get.mockResolvedValue(makeBootstrap());
  const { result } = mount();
  await waitFor(() => expect(result.current.status).toBe("signedIn"));
  post.mockRejectedValueOnce(new ApiError(0, "network_error", "x"));
  await expect(result.current.logout()).rejects.toMatchObject({ code: "network_error" });
  expect(result.current.status).toBe("signedIn");
  post.mockRejectedValueOnce(unauthenticated);
  await act(() => result.current.logout());
  expect(result.current.status).toBe("signedOut");
});

it("asks to sign in when a proxy has replaced the body of the 401", async () => {
  get.mockRejectedValueOnce(new ApiError(401, "http_error", "HTTP 401"));
  const { result } = mount();
  await waitFor(() => expect(result.current).toMatchObject({ status: "signedOut", error: null }));
});

describe("with other tabs", () => {
  const SESSION = "simplepaperless.session";
  const ALEX = makeBootstrap();
  const KIM = makeBootstrap({ user: { id: 8, username: "kim", display_name: "Kim", is_superuser: false } });
  /** Another tab: what it hears, and a way to say something. */
  const openTab = () => {
    const channel = new BroadcastChannel(SESSION);
    const heard: unknown[] = [];
    channel.onmessage = ({ data }) => heard.push(data);
    return { heard, say: (message: unknown) => act(async () => channel.postMessage(message)) };
  };
  const mountSignedIn = async () => {
    get.mockResolvedValueOnce(ALEX);
    const { result } = mount();
    await waitFor(() => expect(result.current.status).toBe("signedIn"));
    get.mockClear();
    return result;
  };
  const mountSignedOut = async () => {
    get.mockRejectedValueOnce(unauthenticated);
    const { result } = mount();
    await waitFor(() => expect(result.current.status).toBe("signedOut"));
    get.mockClear();
    return result;
  };

  it("announces a sign-in with the id and nothing else, and a sign-out", async () => {
    const result = await mountSignedOut();
    const tab = openTab();
    post.mockResolvedValueOnce(ALEX);
    get.mockResolvedValueOnce(ALEX);
    await act(() => result.current.login({ username: "alex", password: "p" }));
    expect(tab.heard).toEqual([{ type: "signedIn", userId: 3 }]);
    post.mockResolvedValueOnce(undefined);
    await act(() => result.current.logout());
    expect(tab.heard.slice(1)).toEqual([{ type: "signedOut", reason: "signedOut" }]);
  });

  it("announces a sign-in that came by navigation when it is asked to", async () => {
    const result = await mountSignedIn();
    const tab = openTab();
    expect(tab.heard).toEqual([]);
    act(() => result.current.announceSignIn());
    expect(tab.heard).toEqual([{ type: "signedIn", userId: 3 }]);
  });

  it("has no sign-in to announce while signed out", async () => {
    const result = await mountSignedOut();
    const tab = openTab();
    act(() => result.current.announceSignIn());
    expect(tab.heard).toEqual([]);
  });

  it("announces a session that ended, once", async () => {
    const result = await mountSignedIn();
    const tab = openTab();
    // Every request on its way is refused.
    act(() => {
      session.end();
      session.end();
    });
    expect(result.current).toMatchObject({ status: "signedOut", signedOutReason: "expired" });
    expect(tab.heard).toEqual([{ type: "signedOut", reason: "expired" }]);
  });

  it("announces no sign-out that the gateway did not get, and no refused sign-in", async () => {
    const result = await mountSignedIn();
    const tab = openTab();
    post.mockRejectedValue(new ApiError(0, "network_error", "x"));
    await expect(result.current.logout()).rejects.toBeInstanceOf(ApiError);
    await expect(result.current.login({ token: "t" })).rejects.toBeInstanceOf(ApiError);
    expect(tab.heard).toEqual([]);
  });

  it("is signed out by a sign-out elsewhere, and passes nothing on", async () => {
    const result = await mountSignedIn();
    const tab = openTab();
    await tab.say({ type: "signedOut" });
    expect(result.current).toMatchObject({
      status: "signedOut", signedOutReason: "signedOut", bootstrap: null,
    });
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(tab.heard).toEqual([]);
  });

  it("shows an expired session as the tab does that noticed it, with the way back", async () => {
    get.mockImplementation(async (path) => (path === "/bootstrap" ? ALEX : { results: [] }));
    const open = () => {
      const router = createMemoryRouter(
        [
          { path: "/login", element: <LoginPage /> },
          { path: "*", element: <RequireAuth><p>documents</p></RequireAuth> },
        ],
        { initialEntries: ["/documents/4?query=x"] },
      );
      const view = render(
        <NotifyProvider>
          <AuthProvider><RouterProvider router={router} /></AuthProvider>
        </NotifyProvider>,
      );
      return { router, page: within(view.container) };
    };
    // The client tells the last one that was opened.
    const [told, noticed] = [open(), open()];
    expect(await told.page.findByText("documents")).toBeInTheDocument();
    expect(await noticed.page.findByText("documents")).toBeInTheDocument();
    act(() => session.end());
    for (const { router, page } of [noticed, told]) {
      expect(await page.findByRole("alert")).toHaveTextContent(/session/i);
      expect(router.state.location).toMatchObject({
        pathname: "/login", search: "?next=%2Fdocuments%2F4%3Fquery%3Dx",
      });
    }
  });

  it("still knows that its session had expired when another tab says so too", async () => {
    const result = await mountSignedIn();
    act(() => session.end());
    await openTab().say({ type: "signedOut" });
    expect(result.current.signedOutReason).toBe("expired");
  });

  it("does not let a check from before a sign-out elsewhere sign it in", async () => {
    let answer = (_: unknown) => {};
    get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { result } = mount();
    await openTab().say({ type: "signedOut" });
    expect(result.current.status).toBe("signedOut");
    await act(async () => answer(ALEX));
    expect(result.current.status).toBe("signedOut");
  });

  it("picks up a sign-in elsewhere, and passes nothing on", async () => {
    const result = await mountSignedOut();
    const tab = openTab();
    get.mockResolvedValueOnce(ALEX);
    await tab.say({ type: "signedIn", userId: 3 });
    await waitFor(() => expect(result.current.status).toBe("signedIn"));
    expect(get.mock.calls).toEqual([["/bootstrap"]]);
    expect(tab.heard).toEqual([]);
  });

  it("does not pick up a session that has ended again before the answer", async () => {
    const result = await mountSignedOut();
    const tab = openTab();
    let answer = (_: unknown) => {};
    get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await tab.say({ type: "signedIn", userId: 3 });
    await tab.say({ type: "signedOut" });
    await act(async () => answer(ALEX));
    expect(result.current.status).toBe("signedOut");
  });

  it("asks again after a sign-in elsewhere, whatever a check from before it says", async () => {
    let refuse = (_: unknown) => {};
    get.mockReturnValueOnce(new Promise((_resolve, reject) => (refuse = reject)));
    const { result } = mount();
    get.mockResolvedValueOnce(ALEX);
    await openTab().say({ type: "signedIn", userId: 3 });
    await act(async () => refuse(unauthenticated));
    expect(result.current.status).toBe("signedIn");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("does nothing when the same user signs in elsewhere", async () => {
    const result = await mountSignedIn();
    const before = result.current;
    await openTab().say({ type: "signedIn", userId: 3 });
    expect(result.current).toBe(before);
    expect(get).not.toHaveBeenCalled();
  });

  it("does not show anything of a user after another one has signed in elsewhere", async () => {
    const result = await mountSignedIn();
    const tab = openTab();
    let answer = (_: unknown) => {};
    get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await tab.say({ type: "signedIn", userId: 8 });
    // Not only once the new session is there.
    expect(result.current).toMatchObject({ status: "signedOut", bootstrap: null });
    expect(result.current.can("view_document")).toBe(false);
    await act(async () => answer(KIM));
    expect(result.current.bootstrap?.user.username).toBe("kim");
    expect(tab.heard).toEqual([]);
  });

  it("settles when both tabs run the app", async () => {
    const [one, two] = [await mountSignedIn(), await mountSignedIn()];
    get.mockResolvedValue(KIM);
    post.mockResolvedValue(KIM);
    await act(() => one.current.login({ token: "t" }));
    await waitFor(() => expect(two.current.bootstrap?.user.id).toBe(8));
    // One to confirm the sign-in, one of the other tab.
    expect(get).toHaveBeenCalledTimes(2);
    await act(() => two.current.logout());
    expect([one.current.status, two.current.status]).toEqual(["signedOut", "signedOut"]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("starts the page over for another user, address and messages included", async () => {
    function Page() {
      const { user } = useBootstrap();
      const [loadedFor] = useState(user.username);
      const notify = useNotify();
      return (
        <button onClick={() => notify.success("Letter saved", { action: { label: "Undo", onClick: vi.fn() } })}>
          {loadedFor}
        </button>
      );
    }
    get.mockImplementation(async (path) => (path === "/bootstrap" ? ALEX : { results: [] }));
    const router = createMemoryRouter(
      [
        { path: "/login", element: <LoginPage /> },
        {
          element: <RequireAuth><AppLayout /></RequireAuth>,
          children: [{ path: "/documents", element: <Page /> }],
        },
      ],
      { initialEntries: ["/documents?query=diagnosis"] },
    );
    render(
      <ThemeModeProvider>
        <NotifyProvider>
          <AuthProvider><RouterProvider router={router} /></AuthProvider>
        </NotifyProvider>
      </ThemeModeProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "alex" }));
    expect(await screen.findByText("Letter saved")).toBeInTheDocument();
    get.mockImplementation(async (path) => (path === "/bootstrap" ? KIM : { results: [] }));
    await openTab().say({ type: "signedIn", userId: 8 });
    expect(await screen.findByRole("button", { name: "kim" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "alex" })).not.toBeInTheDocument();
    expect(screen.queryByText("Letter saved")).not.toBeInTheDocument();
    expect(router.state.location).toMatchObject({ pathname: "/documents", search: "" });
  });
});
