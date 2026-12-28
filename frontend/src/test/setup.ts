import "@testing-library/jest-dom/vitest";
import "@/i18n";
import { installBroadcastChannel, resetBroadcastChannels } from "./broadcastChannel";
import { installMatchMedia, resetMedia } from "./matchMedia";

installMatchMedia();
installBroadcastChannel();

// jsdom lays nothing out, so there is never a resize to observe.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetMedia();
  resetBroadcastChannels();
});
