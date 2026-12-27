import { screen, waitFor } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { renderWithProviders } from "@/test/render";
import { MAX_PER_CALL, useBulkEdit } from "./useBulkEdit";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const post = vi.mocked(api.post);
const ids = Array.from({ length: MAX_PER_CALL + 1 }, (_, i) => i + 1);

function Harness() {
  const bulk = useBulkEdit();
  return (
    <>
      <button onClick={() => void bulk.run(ids, { action: "set_correspondent", correspondent: 1 })}>run</button>
      <button onClick={() => void bulk.run([1, 2], { action: "delete" })}>delete</button>
    </>
  );
}

it("splits what is too much for one call, and reports what did work before an error", async () => {
  post.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new ApiError(502, "paperless_error", "x"));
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
  post.mockResolvedValue(undefined);
  const changed = vi.fn();
  const stop = appEvents.on("documentsChanged", changed);
  const { user } = renderWithProviders(<Harness />);
  await user.click(screen.getByText("delete"));
  await waitFor(() => expect(changed.mock.calls).toEqual([[{ ids: [1, 2], deleted: true }]]));
  stop();
});
