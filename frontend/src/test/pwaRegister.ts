import type { RegisterSWOptions } from "vite-plugin-pwa/types";
import { vi } from "vitest";

/** Stands in for `virtual:pwa-register`; tests call the options it was given. */
export const registerSW = vi.fn((_options?: RegisterSWOptions) => vi.fn(async () => {}));
