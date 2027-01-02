import { addFiles, carriesFiles, droppedFiles, NO_DETAILS, toFormData } from "./uploadFiles";
import { summarize, type UploadItem, type UploadState } from "./uploadQueue";

const file = (name: string, size = 3) => new File(["x".repeat(size)], name, { lastModified: 1 });

it("takes files up to the limit, once each", () => {
  const a = file("a.pdf", 10);
  const { files, rejected } = addFiles([a], [file("a.pdf", 10), file("b.pdf", 11), file("c.pdf", 0), file("d.pdf")], 10);
  expect(files.map((f) => f.name)).toEqual(["a.pdf", "d.pdf"]);
  expect(rejected).toEqual([
    { name: "b.pdf", reason: "tooLarge" },
    { name: "c.pdf", reason: "empty" },
  ]);
});

it("sends what is set and nothing else", () => {
  const plain = toFormData(file("a.pdf"), { ...NO_DETAILS, title: "  " });
  expect([...plain.keys()]).toEqual(["file"]);
  const full = toFormData(file("a.pdf"), {
    title: " Bill ",
    created: "2026-01-02",
    correspondent: 7,
    documentType: 2,
    storagePath: 11,
    tags: [1, 5],
  });
  expect(full.get("title")).toBe("Bill");
  expect(full.get("created")).toBe("2026-01-02");
  expect(full.get("correspondent")).toBe("7");
  expect(full.get("document_type")).toBe("2");
  expect(full.getAll("tags")).toEqual(["1", "5"]);
  expect(full.get("storage_path")).toBe("11");
  expect((full.get("file") as File).name).toBe("a.pdf");
});

it("knows files from other drags and leaves out folders", () => {
  expect(carriesFiles({ types: ["text/plain"] } as unknown as DataTransfer)).toBe(false);
  expect(carriesFiles({ types: ["Files"] } as unknown as DataTransfer)).toBe(true);
  expect(carriesFiles(null)).toBe(false);
  const item = (f: File, isDirectory: boolean) => ({
    kind: "file",
    getAsFile: () => f,
    webkitGetAsEntry: () => ({ isDirectory }),
  });
  const transfer = { items: [item(file("a.pdf"), false), item(file("folder"), true)], files: [] };
  expect(droppedFiles(transfer as unknown as DataTransfer).map((f) => f.name)).toEqual(["a.pdf"]);
});

it("sums up the queue", () => {
  const items = (...states: UploadState[]) => states.map((state) => ({ state }) as UploadItem);
  expect(summarize([]).progress).toBe(0);
  const summary = summarize(
    items(
      { status: "queued" },
      { status: "uploading", progress: 0.5 },
      { status: "processing" },
      { status: "failed", error: null, message: "x" },
    ),
  );
  expect(summary).toMatchObject({ total: 4, sending: 2, processing: 1, failed: 1 });
  expect(summary.progress).toBeCloseTo((0 + 0.4 + 0.85 + 1) / 4);
  expect(summarize(items({ status: "done", documentId: 1 })).progress).toBe(1);
});

it("counts an upload of unknown progress as half sent", () => {
  const states: UploadState[] = [{ status: "uploading", progress: null }, { status: "queued" }];
  const summary = summarize(states.map((state) => ({ state }) as UploadItem));
  expect(summary).toMatchObject({ total: 2, sending: 2 });
  expect(summary.progress).toBeCloseTo(0.4 / 2);
});
