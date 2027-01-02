import { act, createEvent, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { api, ApiError, type UploadOptions } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { makeBootstrap, makeCorrespondent, makeStoragePath, makeTag, READ_ONLY } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import { UploadProvider, useUpload } from "./UploadProvider";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const pdf = (name: string, size = 5) => new File(["x".repeat(size)], name, { type: "application/pdf" });
const task = (status: string, extra = {}) => ({ task_id: "t", status, message: null, document_id: null, file_name: null, ...extra });

const onChanged = vi.fn();
let unsubscribe: () => void;
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
  unsubscribe = appEvents.on("documentsChanged", onChanged);
});
afterEach(() => {
  unsubscribe();
  delete window.webkit;
  vi.useRealTimers();
});

function Opener() {
  const { openUpload } = useUpload();
  return <button onClick={() => openUpload()}>open</button>;
}
function mount(options: RenderOptions = {}) {
  return renderWithProviders(
    <UploadProvider>
      <Opener />
    </UploadProvider>,
    {
      route: "/documents",
      reference: {
        tags: [makeTag(1, "Invoice")],
        correspondents: [makeCorrespondent(7, "City Power")],
        storagePaths: [makeStoragePath(11, "Finance/Bank")],
      },
      ...options,
    },
  );
}
const choose = (...files: File[]) =>
  fireEvent.change(screen.getByLabelText("Choose files", { selector: "input" }), { target: { files } });
const start = (count: number) =>
  fireEvent.click(screen.getByRole("button", { name: `Upload ${count} file${count === 1 ? "" : "s"}` }));
const openDialog = async () => {
  fireEvent.click(screen.getByText("open"));
  return screen.findByRole("dialog");
};

/** An upload the test finishes itself. */
function heldUpload() {
  const calls: { options: UploadOptions; accept: () => void; form: FormData }[] = [];
  vi.mocked(api.upload).mockImplementation((_path, form, options = {}) =>
    new Promise((resolve, reject) => {
      options.signal?.addEventListener("abort", () => reject(new DOMException("x", "AbortError")));
      calls.push({ options, form, accept: () => resolve({ task_id: "t" } as never) });
    }),
  );
  return calls;
}

it("refuses a file above the limit before sending anything", async () => {
  mount({ bootstrap: makeBootstrap({ limits: { max_upload_mb: 1, max_documents: 1 } }) });
  await openDialog();
  choose(pdf("big.pdf", 1024 * 1024 + 1), pdf("ok.pdf"));
  expect(screen.getByRole("alert")).toHaveTextContent("“big.pdf” is larger than 1 MB");
  expect(within(screen.getByRole("list", { name: "Chosen files" })).getAllByRole("listitem")).toHaveLength(1);
  start(1);
  await waitFor(() => expect(api.upload).toHaveBeenCalledTimes(1));
});

it("removes a chosen file, and offers a title for a single one only", async () => {
  mount();
  await openDialog();
  choose(pdf("a.pdf"), pdf("b.pdf"));
  expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove a.pdf" }));
  expect(screen.queryByText("a.pdf")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Title")).toHaveAttribute("placeholder", "b");
});

it("sends the details, shows progress and polls until the document is there", async () => {
  const calls = heldUpload();
  vi.mocked(api.get)
    .mockRejectedValueOnce(new ApiError(404, "not_found", "x"))
    .mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"))
    .mockResolvedValueOnce(task("started"))
    .mockResolvedValue(task("success", { document_id: 57 }));
  const { user, router } = mount();
  await openDialog();
  choose(pdf("scan.pdf"));
  await user.type(screen.getByLabelText("Title"), "Bill");
  await user.click(screen.getByLabelText("Correspondent"));
  await user.click(await screen.findByRole("option", { name: /City Power/ }));
  await user.click(screen.getByLabelText("Storage path"));
  await user.click(await screen.findByRole("option", { name: /Finance\/Bank/ }));
  start(1);

  expect(calls[0].form.get("title")).toBe("Bill");
  expect(calls[0].form.get("correspondent")).toBe("7");
  expect(calls[0].form.get("storage_path")).toBe("11");
  act(() => calls[0].options.onProgress?.(0.42));
  expect(screen.getByText("Uploading, 42%")).toBeVisible();
  await act(async () => calls[0].accept());
  expect(screen.getByText("Processing in Paperless-ngx…")).toBeVisible();

  const open = await screen.findByRole("button", { name: "Open scan.pdf" }, { timeout: 10_000 });
  expect(api.get).toHaveBeenCalledTimes(4);
  expect(api.get).toHaveBeenCalledWith("/tasks/t", expect.anything());
  expect(onChanged).toHaveBeenCalledExactlyOnceWith({ ids: [57] });
  await user.click(open);
  expect(router.state.location.pathname).toBe("/documents/57");
});

it("follows the progress of the request in a browser", async () => {
  const calls = heldUpload();
  mount();
  await openDialog();
  choose(pdf("a.pdf"));
  start(1);
  expect(await screen.findByText("Uploading, 0%")).toBeVisible();
  const bar = screen.getByRole("progressbar", { name: "a.pdf" });
  expect(bar).toHaveAttribute("aria-valuenow", "0");
  act(() => calls[0].options.onProgress?.(1));
  expect(await screen.findByText("Uploading, 100%")).toBeVisible();
  expect(bar).toHaveAttribute("aria-valuenow", "100");
});

it("does not claim to know the progress inside the native app", async () => {
  const postMessage = vi.fn().mockResolvedValue({ scan: false });
  window.webkit = { messageHandlers: { simplePaperless: { postMessage } } };
  const calls = heldUpload();
  vi.mocked(api.get).mockResolvedValue(task("pending"));
  mount();
  await openDialog();
  choose(pdf("a.pdf"));
  start(1);
  expect(await screen.findByText("Uploading…")).toBeVisible();
  act(() => calls[0].options.onProgress?.(1));
  expect(screen.getByText("Uploading…")).toBeVisible();
  expect(screen.getByRole("progressbar", { name: "a.pdf" })).not.toHaveAttribute("aria-valuenow");
  await act(async () => calls[0].accept());
  expect(await screen.findByText("Processing in Paperless-ngx…")).toBeVisible();
});

it("sends one file at a time", async () => {
  const calls = heldUpload();
  vi.mocked(api.get).mockResolvedValue(task("pending"));
  mount();
  await openDialog();
  choose(pdf("a.pdf"), pdf("b.pdf"));
  start(2);
  expect(calls).toHaveLength(1);
  expect(screen.getByText("Waiting")).toBeVisible();
  await act(async () => calls[0].accept());
  await waitFor(() => expect(calls).toHaveLength(2));
  expect((calls[1].form.get("file") as File).name).toBe("b.pdf");
});

it("shows why Paperless-ngx refused a file, and tries again", async () => {
  vi.mocked(api.upload).mockResolvedValue({ task_id: "t" });
  vi.mocked(api.get).mockResolvedValueOnce(task("failure", { message: "a.pdf: It is a duplicate of Bill (#12)." }));
  const { user } = mount();
  await openDialog();
  choose(pdf("a.pdf"));
  start(1);
  expect(await screen.findByText("It is a duplicate of Bill (#12).", {}, { timeout: 5000 })).toBeVisible();
  expect(onChanged).not.toHaveBeenCalled();
  vi.mocked(api.get).mockResolvedValue(task("success", { document_id: 9 }));
  await user.click(screen.getByRole("button", { name: "Try a.pdf again" }));
  expect(await screen.findByRole("button", { name: "Open a.pdf" }, { timeout: 5000 })).toBeVisible();
  expect(api.upload).toHaveBeenCalledTimes(2);
});

it("goes on with the next file when one is refused at once", async () => {
  vi.mocked(api.upload)
    .mockRejectedValueOnce(new ApiError(413, "file_too_large", "x"))
    .mockResolvedValue({ task_id: "t" });
  vi.mocked(api.get).mockResolvedValue(task("success", { document_id: 9 }));
  mount();
  await openDialog();
  choose(pdf("a.pdf"), pdf("b.pdf"));
  start(2);
  expect(await screen.findByText("The file is too large.")).toBeVisible();
  expect(await screen.findByRole("button", { name: "Open b.pdf" }, { timeout: 5000 })).toBeVisible();
});

it("does not call a file failed when its task may not be read", async () => {
  vi.mocked(api.upload).mockResolvedValue({ task_id: "t" });
  vi.mocked(api.get).mockRejectedValue(new ApiError(403, "permission_denied", "x"));
  mount();
  await openDialog();
  choose(pdf("a.pdf"));
  start(1);
  expect(await screen.findByText(/^Sent\. It appears in the list/, {}, { timeout: 5000 })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Try a.pdf again" })).not.toBeInTheDocument();
});

it("cancels the running upload and starts the next", async () => {
  const calls = heldUpload();
  mount();
  await openDialog();
  choose(pdf("a.pdf"), pdf("b.pdf"));
  start(2);
  fireEvent.click(screen.getByRole("button", { name: "Cancel a.pdf" }));
  expect(calls[0].options.signal?.aborted).toBe(true);
  expect(screen.queryByText("a.pdf")).not.toBeInTheDocument();
  await waitFor(() => expect(calls).toHaveLength(2));
});

it("goes on in a panel after the dialog is closed", async () => {
  const calls = heldUpload();
  vi.mocked(api.get).mockResolvedValue(task("success", { document_id: 57 }));
  const { user } = mount();
  await openDialog();
  choose(pdf("a.pdf"));
  start(1);
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);

  await user.click(screen.getByRole("button", { name: "Continue in background" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const panel = screen.getByRole("region", { name: "Uploads" });
  expect(within(panel).getByText("Uploading 1 file")).toBeVisible();
  expect(within(panel).queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();
  await user.click(within(panel).getByRole("button", { name: "Show uploads" }));
  expect(within(panel).getByText("a.pdf")).toBeInTheDocument();
  await act(async () => calls[0].accept());
  expect(await within(panel).findByText("1 file uploaded", {}, { timeout: 5000 })).toBeVisible();
  await user.click(within(panel).getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("region", { name: "Uploads" })).not.toBeInTheDocument();
});

function drag(type: "dragOver" | "drop", types: string[], files: File[] = []) {
  const event = createEvent[type](window, { dataTransfer: { types, files, items: [] } });
  fireEvent(window, event);
  return event;
}

it("shows the overlay for files only, and opens with what is dropped", async () => {
  mount();
  expect(drag("dragOver", ["text/plain"]).defaultPrevented).toBe(false);
  expect(screen.queryByTestId("drop-overlay")).not.toBeInTheDocument();
  expect(drag("dragOver", ["Files"]).defaultPrevented).toBe(true);
  expect(screen.getByTestId("drop-overlay")).toBeInTheDocument();
  drag("drop", ["Files"], [pdf("dropped.pdf")]);
  expect(await screen.findByRole("dialog")).toHaveTextContent("dropped.pdf");
  await waitFor(() => expect(screen.queryByTestId("drop-overlay")).not.toBeInTheDocument());
  drag("drop", ["Files"], [pdf("more.pdf")]);
  expect(screen.getByRole("button", { name: "Upload 2 files" })).toBeVisible();
});

it("offers the camera on a phone only", async () => {
  mount();
  await openDialog();
  expect(screen.queryByRole("button", { name: "Take a photo" })).not.toBeInTheDocument();
  act(() => setViewportWidth(390));
  expect(await screen.findByRole("button", { name: "Take a photo" })).toBeVisible();
  expect(screen.getByLabelText("Take a photo", { selector: "input" })).toHaveAttribute("capture", "environment");
});

it("is absent without the permission", () => {
  mount({ bootstrap: { permissions: READ_ONLY } });
  fireEvent.click(screen.getByText("open"));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(drag("dragOver", ["Files"]).defaultPrevented).toBe(false);
  expect(screen.queryByTestId("drop-overlay")).not.toBeInTheDocument();
});
