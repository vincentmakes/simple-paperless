import { useSyncExternalStore } from "react";
import { isNativeShell } from "@/lib/nativeShell";

/** Not in TypeScript's DOM types: only Chromium browsers have it. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

/**
 * - `offered`: the browser can install the app when asked
 * - `ios`: only by hand, from the browser's Share menu
 * - `none`: installed already, or not possible here
 */
export type InstallState = "offered" | "ios" | "none";

let offer: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function setOffer(next: BeforeInstallPromptEvent | null): void {
  offer = next;
  for (const listener of listeners) listener();
}

/** Keep the browser's offer for the button in Settings. Call once, at start. */
export function listenForInstallPrompt(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    // No banner of the browser's own over the page.
    event.preventDefault();
    setOffer(event as BeforeInstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => setOffer(null));
}

/** Show the browser's own install dialog. An offer can be used only once. */
export async function install(): Promise<void> {
  const current = offer;
  setOffer(null);
  await current?.prompt();
}

function isInstalled(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  // An iPad calls itself a Mac; no Mac has a touch screen.
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

function getState(): InstallState {
  // In the native app, an iPhone would otherwise be told to use a Share menu that is not there.
  if (isNativeShell() || isInstalled()) return "none";
  if (offer) return "offered";
  return isIos() ? "ios" : "none";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, getState);
}
