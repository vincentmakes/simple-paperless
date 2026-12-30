import { act } from "@testing-library/react";
import { vi } from "vitest";

/** The app goes to the background, or comes back from there. */
export function setVisibility(state: DocumentVisibilityState): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

/** The user comes back to the app after `ms`. */
export function returnAfter(ms: number): void {
  const later = Date.now() + ms;
  setVisibility("hidden");
  const clock = vi.spyOn(Date, "now").mockReturnValue(later);
  setVisibility("visible");
  clock.mockRestore();
}
