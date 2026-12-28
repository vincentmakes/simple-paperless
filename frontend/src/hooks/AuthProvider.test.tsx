import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { api, ApiError } from "@/api/client";
import { makeBootstrap, READ_ONLY } from "@/test/fixtures";
import AuthProvider from "./AuthProvider";
import { SessionNotKeptError, useAuth } from "./useAuth";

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
