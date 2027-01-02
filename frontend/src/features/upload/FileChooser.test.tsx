import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { getNativeCapabilities, scanDocument } from "@/lib/nativeShell";
import { makeBootstrap } from "@/test/fixtures";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import { UploadProvider, useUpload } from "./UploadProvider";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/lib/nativeShell", () => ({
  isNativeShell: () => true,
  getNativeCapabilities: vi.fn(),
  subscribeToNativeCapabilities: () => () => {},
  scanDocument: vi.fn(),
}));

const inBrowser = { scan: false };
const onIphone = { scan: true };
const pdf = (size = 5) => new File(["x".repeat(size)], "Scan 1.pdf", { type: "application/pdf" });

beforeEach(() => {
  vi.mocked(scanDocument).mockReset();
  vi.mocked(getNativeCapabilities).mockReturnValue(onIphone);
});

function Opener() {
  const { openUpload } = useUpload();
  return <button onClick={() => openUpload()}>open</button>;
}

async function openDialog(options: RenderOptions = {}) {
  const view = renderWithProviders(
    <UploadProvider>
      <Opener />
    </UploadProvider>,
    { route: "/documents", ...options },
  );
  fireEvent.click(screen.getByText("open"));
  await screen.findByRole("dialog");
  return view;
}

/** A scanner that stays open until the test closes it. */
function heldScan() {
  let finish = (_: File | null) => {};
  vi.mocked(scanDocument).mockReturnValue(new Promise((resolve) => (finish = resolve)));
  return (file: File | null) => act(async () => finish(file));
}

const scanButton = () => screen.getByRole("button", { name: /Scan$/ });

it("offers no scanner where there is none", async () => {
  vi.mocked(getNativeCapabilities).mockReturnValue(inBrowser);
  await openDialog();
  expect(screen.getByRole("button", { name: "Choose files" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Scan" })).not.toBeInTheDocument();
});

it("adds a scan to the chosen files, and the next one to both", async () => {
  vi.mocked(scanDocument).mockResolvedValueOnce(pdf()).mockResolvedValueOnce(pdf(6));
  const { user } = await openDialog();
  await user.click(scanButton());
  const files = await screen.findByRole("list", { name: "Chosen files" });
  expect(within(files).getByText("Scan 1.pdf")).toBeInTheDocument();
  expect(screen.getByLabelText("Title")).toHaveAttribute("placeholder", "Scan 1");
  await user.click(scanButton());
  expect(await screen.findByRole("button", { name: "Upload 2 files" })).toBeVisible();
});

it("holds a scan to the same limit as any other file", async () => {
  vi.mocked(scanDocument).mockResolvedValue(pdf(1024 * 1024 + 1));
  const { user } = await openDialog({
    bootstrap: makeBootstrap({ limits: { max_upload_mb: 1, max_documents: 1 } }),
  });
  await user.click(scanButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("“Scan 1.pdf” is larger than 1 MB");
  expect(screen.queryByRole("list", { name: "Chosen files" })).not.toBeInTheDocument();
});

it("is busy while the scanner is open, and a cancelled scan changes nothing", async () => {
  const finish = heldScan();
  await openDialog();
  fireEvent.click(scanButton());
  expect(scanButton()).toBeDisabled();
  expect(within(scanButton()).getByRole("progressbar")).toBeInTheDocument();
  fireEvent.click(scanButton());
  expect(scanDocument).toHaveBeenCalledTimes(1);
  await finish(null);
  expect(scanButton()).toBeEnabled();
  expect(screen.queryByRole("list", { name: "Chosen files" })).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("says when a scan failed, and can be used again", async () => {
  vi.mocked(scanDocument).mockRejectedValue(new Error("no camera"));
  const { user } = await openDialog();
  await user.click(scanButton());
  expect(await screen.findByText("The document could not be scanned. Try again.")).toBeVisible();
  expect(scanButton()).toBeEnabled();
  expect(screen.queryByRole("list", { name: "Chosen files" })).not.toBeInTheDocument();
});

it("drops a scan that arrives after the dialog was closed", async () => {
  const finish = heldScan();
  const { user } = await openDialog();
  await user.click(scanButton());
  await user.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await finish(pdf());
  await user.click(screen.getByText("open"));
  await screen.findByRole("dialog");
  expect(screen.queryByRole("list", { name: "Chosen files" })).not.toBeInTheDocument();
});
