import { documentFileUrl } from "./documentFileUrl";

it("changes with the file, and with nothing else of the document", () => {
  const document = { id: 5, file_version: 5, modified: "2026-01-01T00:00:00Z" };
  const url = documentFileUrl(document, "preview");
  expect(url).toBe("/api/v1/documents/5/preview?v=5");
  expect(documentFileUrl({ ...document, modified: "2026-02-02T00:00:00Z" } as typeof document, "preview")).toBe(url);
  expect(documentFileUrl({ ...document, file_version: 9 }, "preview")).toBe("/api/v1/documents/5/preview?v=9");
});

it("names each file, and works without a version", () => {
  expect(documentFileUrl({ id: 5, file_version: null }, "thumb")).toBe("/api/v1/documents/5/thumb");
  expect(documentFileUrl({ id: 5, file_version: 7 }, "download", { original: true })).toBe(
    "/api/v1/documents/5/download?original=true&v=7",
  );
});
