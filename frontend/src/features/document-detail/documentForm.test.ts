import type { DocumentRow } from "@/types";
import { changedFields, serverErrors, toValues, validate } from "./documentForm";
import { fileTypeName } from "./fileType";

const row = {
  title: "Bill",
  correspondent: 7,
  document_type: null,
  storage_path: 11,
  tags: [1, 5],
  created: "2026-03-04",
  archive_serial_number: 12,
} as DocumentRow;
const changed = (edits: object) => changedFields(row, { ...toValues(row), ...edits });

it("sees no change in the same values, however written", () => {
  expect(changed({})).toEqual({});
  expect(changed({ title: " Bill ", tags: [5, 1], archive_serial_number: " 12 " })).toEqual({});
});

it("names only what changed", () => {
  expect(changed({ title: "New" })).toEqual({ title: "New" });
  expect(changed({ correspondent: null, tags: [1] })).toEqual({ correspondent: null, tags: [1] });
  expect(changed({ storage_path: null })).toEqual({ storage_path: null });
  expect(changed({ archive_serial_number: "" })).toEqual({ archive_serial_number: null });
  expect(changed({ archive_serial_number: "13", document_type: 2 })).toEqual({
    archive_serial_number: 13,
    document_type: 2,
  });
});

it("finds what cannot be sent", () => {
  const problems = (edits: object) => {
    const values = { ...toValues(row), ...edits };
    return validate(changedFields(row, values), values);
  };
  expect(problems({ title: "New" })).toEqual({});
  expect(problems({ title: "  " })).toEqual({ title: "titleRequired" });
  expect(problems({ title: "x".repeat(129) })).toEqual({ title: "titleTooLong" });
  expect(problems({ created: "" })).toEqual({ created: "createdRequired" });
  for (const asn of ["1.5", "-1", "abc", "4294967296"]) {
    expect(problems({ archive_serial_number: asn })).toEqual({ archive_serial_number: "asnInvalid" });
  }
});

it("sorts server errors onto fields", () => {
  expect(serverErrors({ title: ["too long."] })).toEqual({ byField: { title: "Too long." }, rest: false });
  expect(serverErrors({ owner: ["no"] })).toEqual({ byField: {}, rest: true });
  expect(serverErrors(undefined).rest).toBe(true);
});

it("names file types", () => {
  expect(fileTypeName("application/pdf")).toEqual({ kind: "pdf" });
  expect(fileTypeName("image/jpeg")).toEqual({ kind: "image", format: "JPEG" });
  expect(fileTypeName("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toEqual({ kind: "office" });
  expect(fileTypeName("application/x-odd")).toBeNull();
  expect(fileTypeName(null)).toBeNull();
});
