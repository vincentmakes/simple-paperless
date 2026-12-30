import { vi } from "vitest";

/**
 * The API client with its calls stubbed and everything else (ApiError,
 * onSessionEnded, fileUrl) real:
 *
 *   vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
 */
export async function mockClient(original: () => Promise<unknown>) {
  return {
    ...((await original()) as object),
    api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(), upload: vi.fn() },
  };
}
