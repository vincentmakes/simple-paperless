import { act, screen } from "@testing-library/react";
import { registerSW } from "virtual:pwa-register";
import SettingsPage from "@/features/settings/SettingsPage";
import { renderWithProviders } from "@/test/render";
import { listenForInstallPrompt } from "./install";
import UpdateNotice from "./UpdateNotice";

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
});
