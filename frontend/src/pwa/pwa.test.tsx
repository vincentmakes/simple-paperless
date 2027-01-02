import { act, screen } from "@testing-library/react";
import { registerSW } from "virtual:pwa-register";
import { api, ApiError } from "@/api/client";
import SettingsPage from "@/features/settings/SettingsPage";
import { renderWithProviders } from "@/test/render";
import { listenForInstallPrompt } from "./install";
import UpdateNotice from "./UpdateNotice";

vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);

const get = vi.mocked(api.get);

beforeEach(() => void get.mockReset());

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("a new version", () => {
  it("is offered, and loaded only on request", async () => {
    const activate = vi.fn(async () => {});
    vi.mocked(registerSW).mockReturnValue(activate);
    const { user } = renderWithProviders(<UpdateNotice />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    act(() => vi.mocked(registerSW).mock.lastCall?.[0]?.onNeedRefresh?.());
    expect(await screen.findByRole("alert")).toHaveTextContent("A new version is available.");
    expect(activate).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Reload" }));
    expect(activate).toHaveBeenCalledTimes(1);
  });

  describe("after a Reload", () => {
    const KEY = "simplepaperless.update";
    const pressedAt = (version: unknown) =>
      localStorage.setItem(KEY, JSON.stringify({ reloadedFrom: version }));
    const announce = () => act(() => vi.mocked(registerSW).mock.lastCall?.[0]?.onNeedRefresh?.());
    const serverRuns = (version: unknown) => ({ status: "ok", version });
    /** Lets every answer that is there arrive and be rendered. */
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)));

    it("remembers the version it was pressed in", async () => {
      const activate = vi.fn(async () => {
        expect(JSON.parse(localStorage.getItem(KEY) ?? "null")).toEqual({
          reloadedFrom: __APP_VERSION__,
        });
      });
      vi.mocked(registerSW).mockReturnValue(activate);
      const { user } = renderWithProviders(<UpdateNotice />);
      announce();
      await user.click(await screen.findByRole("button", { name: "Reload" }));
      expect(activate).toHaveBeenCalledTimes(1);
      await expect(activate.mock.results[0].value).resolves.toBeUndefined();
      expect(get).not.toHaveBeenCalled();
    });

    it.each([
      ["in an older version", "0.0.0-older"],
      ["in something that is no version", 14],
    ])("is offered without a question when it was pressed %s", async (_, version) => {
      pressedAt(version);
      renderWithProviders(<UpdateNotice />);
      announce();
      expect(await screen.findByRole("alert")).toHaveTextContent("A new version is available.");
      expect(get).not.toHaveBeenCalled();
    });

    it("is not offered again while the server runs the same version", async () => {
      pressedAt(__APP_VERSION__);
      const activate = vi.fn(async () => {});
      vi.mocked(registerSW).mockReturnValue(activate);
      get.mockResolvedValue(serverRuns(__APP_VERSION__));
      renderWithProviders(<UpdateNotice />);
      announce();
      await settle();
      expect(get).toHaveBeenCalledExactlyOnceWith("/health", { signal: expect.any(AbortSignal) });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(activate).not.toHaveBeenCalled();

      // The page stays open until the next release.
      get.mockResolvedValue(serverRuns("0.0.0-newer"));
      announce();
      expect(await screen.findByRole("alert")).toHaveTextContent("A new version is available.");
    });

    it.each([
      ["the server runs another version", async () => serverRuns("0.0.0-newer")],
      ["the server does not answer", async () => Promise.reject(new ApiError(0, "network_error", ""))],
      ["the answer has no version", async () => ({ status: "ok" })],
      ["the answer is empty", async () => undefined],
    ])("is offered when %s", async (_, answer) => {
      pressedAt(__APP_VERSION__);
      get.mockImplementation(answer);
      renderWithProviders(<UpdateNotice />);
      announce();
      expect(await screen.findByRole("alert")).toHaveTextContent("A new version is available.");
    });

    it("counts only the last question when it is announced twice", async () => {
      pressedAt(__APP_VERSION__);
      let answerFirst = (_: unknown) => {};
      get.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
      get.mockResolvedValueOnce(serverRuns(__APP_VERSION__));
      renderWithProviders(<UpdateNotice />);
      announce();
      announce();
      expect(get).toHaveBeenCalledTimes(2);
      answerFirst(serverRuns("0.0.0-newer"));
      await settle();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("is looked for when the app is shown again, at most once an hour", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    renderWithProviders(<UpdateNotice />);
    const update = vi.fn().mockRejectedValue(new TypeError("offline"));
    const registration = { update } as unknown as ServiceWorkerRegistration;
    vi.mocked(registerSW).mock.lastCall?.[0]?.onRegisteredSW?.("/sw.js", registration);
    const show = () => document.dispatchEvent(new Event("visibilitychange"));
    show();
    expect(update).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 61 * 60 * 1000);
    show();
    show();
    expect(update).toHaveBeenCalledTimes(1);
  });
});

describe("installing", () => {
  const heading = () => screen.queryByRole("heading", { name: "Install app" });
  const userAgent = (value: string, touchPoints = 0) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(value);
    Object.defineProperty(navigator, "maxTouchPoints", { value: touchPoints, configurable: true });
  };

  it("says nothing where the browser cannot do it", () => {
    renderWithProviders(<SettingsPage />);
    expect(heading()).not.toBeInTheDocument();
  });

  it("uses the browser's offer, once", async () => {
    listenForInstallPrompt();
    const { user } = renderWithProviders(<SettingsPage />);
    const prompt = vi.fn(async () => {});
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt });
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    await user.click(screen.getByRole("button", { name: "Install" }));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(heading()).not.toBeInTheDocument();
  });

  it.each([
    ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5],
    ["an iPad", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5],
  ])("explains how on %s", (_, agent, touchPoints) => {
    userAgent(agent, touchPoints);
    renderWithProviders(<SettingsPage />);
    expect(heading()).toBeInTheDocument();
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument();
  });

  it("says nothing on a Mac, nor in the installed app", () => {
    userAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
    const { unmount } = renderWithProviders(<SettingsPage />);
    expect(heading()).not.toBeInTheDocument();
    unmount();
    userAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5);
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
    renderWithProviders(<SettingsPage />);
    expect(heading()).not.toBeInTheDocument();
    delete (navigator as { standalone?: boolean }).standalone;
  });

  it("says nothing in the native app on an iPhone", () => {
    userAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5);
    window.webkit = { messageHandlers: { simplePaperless: { postMessage: async () => ({}) } } };
    renderWithProviders(<SettingsPage />);
    expect(heading()).not.toBeInTheDocument();
    delete window.webkit;
  });
});
