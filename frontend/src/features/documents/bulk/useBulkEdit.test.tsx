import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { renderWithProviders } from "@/test/render";
import { useState } from "react";
import { MAX_PER_CALL, QUEUE_TIMEOUT_MS, useBulkEdit, type BulkAction } from "./useBulkEdit";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const post = vi.mocked(api.post);
const ids = Array.from({ length: MAX_PER_CALL + 1 }, (_, i) => i + 1);

function Harness() {
  const bulk = useBulkEdit();
  const [result, setResult] = useState("");
  const run = (documents: number[], action: BulkAction) =>
    void bulk.run(documents, action).then((ok) => setResult(String(ok)));
  return (
    <>
      <button onClick={() => run(ids, { action: "set_correspondent", correspondent: 1 })}>run</button>
      <button onClick={() => run([1, 2], { action: "delete" })}>delete</button>
      <button onClick={() => run([1, 2], { action: "set_storage_path", storage_path: 11 })}>few</button>
      <p data-testid="result">{result}</p>
    </>
  );
}

it("splits what is too much for one call, and reports what did work before an error", async () => {
  post.mockResolvedValueOnce({ task_id: null }).mockRejectedValueOnce(new ApiError(502, "paperless_error", "x"));
  const changed = vi.fn();
  const stop = appEvents.on("documentsChanged", changed);
  const { user } = renderWithProviders(<Harness />);
  await user.click(screen.getByText("run"));
  await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  expect(post.mock.calls.map(([, body]) => (body as { documents: number[] }).documents.length)).toEqual([
    MAX_PER_CALL, 1,
  ]);
  expect(changed.mock.calls[0][0].ids).toHaveLength(MAX_PER_CALL);
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  stop();
});

it("says that deleted documents are gone", async () => {
  post.mockResolvedValue({ task_id: null });
  const changed = vi.fn();
  const stop = appEvents.on("documentsChanged", changed);
  const { user } = renderWithProviders(<Harness />);
  await user.click(screen.getByText("delete"));
  await waitFor(() => expect(changed.mock.calls).toEqual([[{ ids: [1, 2], deleted: true }]]));
  stop();
});

it("stops with the session: neither the rest nor a word about it", async () => {
  const session = new AbortController();
  post.mockReset().mockImplementationOnce(async () => {
    session.abort();
    return { task_id: "t" };
  });
  const changed = vi.fn();
  const stop = appEvents.on("documentsChanged", changed);
  const { user } = renderWithProviders(<Harness />, { auth: { sessionSignal: session.signal } });
  await user.click(screen.getByText("run"));
  await waitFor(() => expect(screen.getByTestId("result")).toHaveTextContent("false"));
  expect(post).toHaveBeenCalledTimes(1);
  expect(api.get).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  stop();
});

describe("a change that Paperless-ngx queued", () => {
  const get = vi.mocked(api.get);
  const task = (status: string, message: string | null = null) => ({ task_id: "t", status, message });
  const changed = vi.fn();
  let stop: () => void;
  beforeEach(() => {
    post.mockReset().mockResolvedValue({ task_id: "t" });
    get.mockReset();
    changed.mockClear();
    stop = appEvents.on("documentsChanged", changed);
    vi.useFakeTimers();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });
  const start = async (what: string) => {
    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByText(what));
    await act(() => vi.advanceTimersByTimeAsync(0));
  };
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it("is reported once it is done, not when it is accepted", async () => {
    get.mockRejectedValueOnce(new ApiError(404, "not_found", "x")).mockResolvedValueOnce(task("started"));
    await start("few");
    await wait(2_500);
    expect(get).toHaveBeenCalledWith("/tasks/t", expect.anything());
    expect(changed).not.toHaveBeenCalled();
    expect(screen.queryByText("2 documents updated")).not.toBeInTheDocument();
    get.mockResolvedValue(task("success"));
    await wait(1_000);
    expect(changed.mock.calls).toEqual([[{ ids: [1, 2] }]]);
    expect(screen.getByText("2 documents updated")).toBeInTheDocument();
    expect(screen.getByTestId("result")).toHaveTextContent("true");
  });

  it("shows why it failed, and looks at the documents again", async () => {
    get.mockResolvedValue(task("failure", "No space left"));
    await start("delete");
    await wait(1_000);
    // Not `deleted`: they are probably still there.
    expect(changed.mock.calls).toEqual([[{ ids: [1, 2] }]]);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Paperless-ngx could not make this change: No space left",
    );
    expect(screen.getByTestId("result")).toHaveTextContent("false");
  });

  it.each([
    ["takes too long", () => get.mockResolvedValue(task("pending")), QUEUE_TIMEOUT_MS + 5_000],
    ["cannot be asked about", () => get.mockRejectedValue(new ApiError(403, "permission_denied", "x")), 1_000],
  ])("refreshes anyway when it %s, and does not claim success", async (_, answer, ms) => {
    answer();
    await start("few");
    await wait(ms);
    expect(changed.mock.calls).toEqual([[{ ids: [1, 2] }]]);
    expect(screen.getByText(/accepted the change but not confirmed it/)).toBeInTheDocument();
    expect(screen.queryByText("2 documents updated")).not.toBeInTheDocument();
  });

  it("waits for all parts at the same time", async () => {
    post.mockReset().mockResolvedValueOnce({ task_id: "a" }).mockResolvedValueOnce({ task_id: "b" });
    get.mockResolvedValue(task("success"));
    await start("run");
    await wait(1_000);
    expect(get.mock.calls.map(([path]) => path).sort()).toEqual(["/tasks/a", "/tasks/b"]);
    expect(changed.mock.calls[0][0].ids).toHaveLength(MAX_PER_CALL + 1);
  });
});
