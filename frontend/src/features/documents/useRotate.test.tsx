import { act, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { api, ApiError } from "@/api/client";
import FilePreview from "@/components/filePreview/FilePreview";
import { appEvents } from "@/lib/appEvents";
import { READ_ONLY } from "@/test/fixtures";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import type { DocumentRow } from "@/types";
import RotateProvider from "./RotateProvider";
import { useRotation } from "./rotateContext";
import { makeRow } from "./testRows";
import { FILE_TIMEOUT_MS, TASK_TIMEOUT_MS } from "./useRotate";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", () => ({
  default: ({ rotation }: Parameters<typeof FilePreview>[0]) =>
    rotation ? (
      <button aria-busy={rotation.busy === 90} onClick={() => void rotation.onRotate(90).then(settled)}>
        rotate
      </button>
    ) : (
      <p>not offered</p>
    ),
}));

const BILL = makeRow(1, { title: "Water bill", file_version: 1 });
const TURNED = { ...BILL, file_version: 8, modified: "2026-02-01T10:00:00Z" };
const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const DONE = "“Water bill” rotated";
const changed = vi.fn();
const settled = vi.hoisted(() => vi.fn());

function File({ document }: { document: DocumentRow }) {
  return <FilePreview kind="pdf" url="/p" downloadUrl="/d" title="x" rotation={useRotation(document)} />;
}
function Host({ documents }: { documents: DocumentRow[] }) {
  // As when the user goes to another page: the provider stays, what asked for the turn does not.
  const [away, setAway] = useState(false);
  return (
    <RotateProvider>
      <button onClick={() => setAway((is) => !is)}>elsewhere</button>
      {!away && documents.map((document) => <File key={document.id} document={document} />)}
    </RotateProvider>
  );
}
const mount = (documents = [BILL], options: RenderOptions = {}) =>
  renderWithProviders(<Host documents={documents} />, options);
const button = () => screen.getByRole("button", { name: "rotate" });

describe("who can turn a document", () => {
  it.each<[string, Partial<DocumentRow>, RenderOptions, boolean]>([
    ["the owner", {}, {}, true],
    ["anyone, if there is no owner", { owner: null }, {}, true],
    ["someone who may change it but does not own it", { owner: 9 }, {}, false],
    [
      "an administrator",
      { owner: 9 },
      { bootstrap: { user: { id: 3, username: "a", display_name: "A", is_superuser: true } } },
      true,
    ],
    ["someone who may only look at it", { user_can_change: false }, {}, false],
    ["someone who may change nothing", {}, { bootstrap: { permissions: READ_ONLY } }, false],
    ["nobody, for a photo", { mime_type: "image/jpeg", archived_file_name: "a.pdf" }, {}, false],
    ["nobody, without a version to wait for", { file_version: null }, {}, false],
  ])("%s", (_, row, options, offered) => {
    mount([{ ...BILL, ...row }], options);
    expect(screen.queryByRole("button", { name: "rotate" }) !== null).toBe(offered);
  });
});

describe("a turn", () => {
  let task: () => Promise<unknown>;
  let document: () => Promise<unknown>;
  let stop: () => void;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    task = async () => ({ task_id: "t", status: "success", message: null });
    document = async () => BILL;
    get.mockImplementation((path) => (path.startsWith("/tasks/") ? task() : document()) as never);
    post.mockResolvedValue({ task_id: "t" });
    stop = appEvents.on("documentsChanged", changed);
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const press = async () => {
    fireEvent.click(button());
    await wait(0);
  };

  it("is done when the document has another file, not when the task is", async () => {
    mount();
    await press();
    expect(post.mock.calls).toEqual([["/documents/1/rotate", { degrees: 90 }]]);
    expect(button()).toHaveAttribute("aria-busy", "true");
    await wait(5_000);
    expect(get).toHaveBeenCalledWith("/tasks/t", expect.anything());
    expect(changed).not.toHaveBeenCalled();
    expect(screen.queryByText(DONE)).not.toBeInTheDocument();

    document = async () => TURNED;
    await wait(5_000);
    expect(changed.mock.calls).toEqual([[{ ids: [1] }]]);
    expect(screen.getByText(DONE)).toBeInTheDocument();
    expect(settled.mock.calls).toEqual([[true]]);
    expect(button()).toHaveAttribute("aria-busy", "false");
  });

  it("goes on without the page it was started on, and is known when that is back", async () => {
    mount();
    await press();
    fireEvent.click(screen.getByText("elsewhere"));
    expect(screen.queryByRole("button", { name: "rotate" })).not.toBeInTheDocument();
    await wait(5_000);
    fireEvent.click(screen.getByText("elsewhere"));
    expect(button()).toHaveAttribute("aria-busy", "true");
    await press();
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("elsewhere"));
    document = async () => TURNED;
    await wait(10_000);
    expect(changed.mock.calls).toEqual([[{ ids: [1] }]]);
    expect(screen.getByText(DONE)).toBeInTheDocument();
  });

  it("is waited for ten minutes, ever less often", async () => {
    mount();
    await press();
    await wait(9 * 60_000);
    expect(button()).toHaveAttribute("aria-busy", "true");
    const looks = get.mock.calls.filter(([path]) => path === "/documents/1").length;
    expect(looks).toBeGreaterThan(50);
    expect(looks).toBeLessThan(65);
    document = async () => TURNED;
    await wait(10_000);
    expect(screen.getByText(DONE)).toBeInTheDocument();
  });

  it("is not taken for an older one that the row does not know of", async () => {
    document = async () => TURNED;
    mount();
    await press();
    await wait(5_000);
    expect(changed).not.toHaveBeenCalled();
  });

  it("ignores a press for the same document meanwhile, not for another", async () => {
    mount([BILL, makeRow(2, { file_version: 2 })]);
    const [first, second] = screen.getAllByRole("button", { name: "rotate" });
    fireEvent.click(first);
    fireEvent.click(first);
    fireEvent.click(second);
    await wait(0);
    fireEvent.click(first);
    await wait(0);
    expect(post.mock.calls.map(([path]) => path)).toEqual(["/documents/1/rotate", "/documents/2/rotate"]);
  });

  it("names the document when its task fails", async () => {
    task = async () => ({ task_id: "t", status: "failure", message: "Rotation failed" });
    mount();
    await press();
    await wait(1_000);
    expect(screen.getByRole("alert")).toHaveTextContent("“Water bill” could not be rotated. Rotation failed");
    expect(changed).not.toHaveBeenCalled();
    expect(button()).toHaveAttribute("aria-busy", "false");
    expect(settled.mock.calls).toEqual([[false]]);
  });

  it("names the document when it is refused", async () => {
    post.mockRejectedValue(new ApiError(403, "permission_denied", "x"));
    mount();
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent("“Water bill” was not changed.");
    expect(changed).not.toHaveBeenCalled();
    expect(button()).toHaveAttribute("aria-busy", "false");
  });

  it("tells the app when the document is gone", async () => {
    document = async () => Promise.reject(new ApiError(404, "not_found", "x"));
    mount();
    await press();
    expect(post).not.toHaveBeenCalled();
    expect(changed.mock.calls).toEqual([[{ ids: [1], deleted: true }]]);
  });

  it("looks at the document although this user may not ask for tasks", async () => {
    task = async () => Promise.reject(new ApiError(403, "permission_denied", "x"));
    mount();
    await press();
    document = async () => TURNED;
    await wait(3_000);
    expect(screen.getByText(DONE)).toBeInTheDocument();
  });

  it("claims nothing that it has not seen, and goes on after a failed look", async () => {
    document = vi
      .fn(async () => BILL)
      .mockResolvedValueOnce(BILL)
      .mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"));
    mount();
    await press();
    await wait(TASK_TIMEOUT_MS + FILE_TIMEOUT_MS + 5_000);
    expect(screen.getByText(/“Water bill” is not rotated yet.*after a refresh/)).toBeInTheDocument();
    expect(screen.queryByText(DONE)).not.toBeInTheDocument();
    expect(changed.mock.calls).toEqual([[{ ids: [1] }]]);
    expect(button()).toHaveAttribute("aria-busy", "false");
  });

  it.each(["read", "sent", "followed", "awaited"])("stops with the session once it is %s", async (point) => {
    const session = new AbortController();
    const end = <T,>(answer: T) => async () => {
      session.abort();
      return answer;
    };
    let reads = 0;
    if (point === "read") document = end(BILL);
    if (point === "sent") post.mockImplementation(end({ task_id: "t" }) as never);
    if (point === "followed") task = end({ task_id: "t", status: "failure", message: "x" });
    if (point === "awaited") document = async () => ((reads += 1) === 1 ? BILL : end(TURNED)());
    mount([BILL], { auth: { sessionSignal: session.signal } });
    await press();
    await wait(10_000);
    expect(session.signal.aborted).toBe(true);
    expect(post).toHaveBeenCalledTimes(point === "read" ? 0 : 1);
    expect(changed).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(DONE)).not.toBeInTheDocument();
  });
});
