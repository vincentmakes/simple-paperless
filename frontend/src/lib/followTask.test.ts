import { api, ApiError } from "@/api/client";
import { followTask, pollDelay } from "./followTask";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
const get = vi.mocked(api.get);
const task = (status: string, extra = {}) => ({ task_id: "t", status, message: null, document_id: null, ...extra });

beforeEach(() => {
  get.mockReset();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("asks less often as time goes by", () => {
  expect(pollDelay(0)).toBe(1000);
  expect(pollDelay(6)).toBeGreaterThan(1000);
  expect(pollDelay(500)).toBe(5000);
});

it("asks again while the task is not known yet, until it has ended", async () => {
  get
    .mockRejectedValueOnce(new ApiError(404, "not_found", "x"))
    .mockResolvedValueOnce(task("started"))
    .mockResolvedValueOnce(task("failure", { message: "disk full" }));
  const outcome = followTask("t", { timeoutMs: 60_000 });
  await vi.advanceTimersByTimeAsync(3_000);
  await expect(outcome).resolves.toEqual({ status: "failure", message: "disk full" });
  expect(get).toHaveBeenCalledTimes(3);
});

it("gives up when the time is up, and at once when it may not ask", async () => {
  get.mockResolvedValue(task("pending"));
  const late = followTask("t", { timeoutMs: 10_000 });
  await vi.advanceTimersByTimeAsync(16_000);
  await expect(late).resolves.toEqual({ status: "unknown" });

  get.mockReset().mockRejectedValue(new ApiError(403, "permission_denied", "x"));
  const refused = followTask("t", { timeoutMs: 60_000 });
  await vi.advanceTimersByTimeAsync(1_000);
  await expect(refused).resolves.toEqual({ status: "unknown" });
  expect(get).toHaveBeenCalledTimes(1);
});
