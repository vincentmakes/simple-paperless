import { fileTypeIcon, fileTypeName } from "./fileType";

it("names file types", () => {
  expect(fileTypeName("application/pdf")).toEqual({ kind: "pdf" });
  expect(fileTypeName("image/jpeg")).toEqual({ kind: "image", format: "JPEG" });
  expect(fileTypeName("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toEqual({ kind: "office" });
  expect(fileTypeName("application/x-odd")).toBeNull();
  expect(fileTypeName(null)).toBeNull();
});

it("has one icon for PDFs, one for images and one for the rest", () => {
  expect(fileTypeIcon("application/pdf")).toBe("picture_as_pdf");
  expect(fileTypeIcon("image/tiff")).toBe("image");
  for (const other of ["text/plain", "message/rfc822", "application/x-odd", null]) {
    expect(fileTypeIcon(other)).toBe("description");
  }
});
