import { readFileSync } from "node:fs";
import path from "node:path";
import { encodeMultipart } from "./multipart";

afterEach(() => vi.restoreAllMocks());

async function encode(form: FormData) {
  const { body, contentType } = encodeMultipart(form);
  const bytes = new Uint8Array(await body.arrayBuffer());
  const boundary = contentType.replace("multipart/form-data; boundary=", "");
  return { bytes, boundary, text: new TextDecoder().decode(bytes) };
}

function formOf(...entries: [string, string | File][]): FormData {
  const form = new FormData();
  for (const [name, value] of entries) {
    if (typeof value === "string") form.append(name, value);
    else form.append(name, value, value.name);
  }
  return form;
}

it("writes texts and a file in their order, several of one name included", async () => {
  const file = new File(["%PDF-1.7\n%âã"], "März 2027.pdf", { type: "application/pdf" });
  const { text, boundary } = await encode(
    formOf(["title", "Büro"], ["tags", "3"], ["tags", "7"], ["file", file]),
  );
  expect(text.split(`--${boundary}`)).toEqual([
    "",
    '\r\nContent-Disposition: form-data; name="title"\r\n\r\nBüro\r\n',
    '\r\nContent-Disposition: form-data; name="tags"\r\n\r\n3\r\n',
    '\r\nContent-Disposition: form-data; name="tags"\r\n\r\n7\r\n',
    '\r\nContent-Disposition: form-data; name="file"; filename="März 2027.pdf"\r\n' +
      // The bytes of a file are never touched, a single line feed included.
      "Content-Type: application/pdf\r\n\r\n%PDF-1.7\n%âã\r\n",
    "--\r\n",
  ]);
});

it("lets no name end its own quotes or line", async () => {
  const { text } = await encode(
    formOf(['a"b\nc', "x"], ["file", new File([""], 'quote" \r\nbreak.pdf')]),
  );
  expect(text).toContain('name="a%22b%0D%0Ac"\r\n');
  expect(text).toContain('filename="quote%22 %0D%0Abreak.pdf"\r\n');
});

it("gives a file without a type the general one", async () => {
  const { text } = await encode(formOf(["file", new File(["x"], "scan")]));
  expect(text).toContain("Content-Type: application/octet-stream\r\n\r\nx\r\n");
});

it("writes every line break of a text as browsers do", async () => {
  const { text } = await encode(formOf(["title", "a\nb\rc\r\nd"]));
  expect(text).toContain("\r\n\r\na\r\nb\r\nc\r\nd\r\n");
});

it("takes another boundary each time, which a header can hold", async () => {
  const boundaries = [(await encode(formOf())).boundary, (await encode(formOf())).boundary];
  expect(boundaries[0]).not.toBe(boundaries[1]);
  // RFC 2046, 5.1.1: 70 characters at most, and these need no quotes.
  for (const boundary of boundaries) expect(boundary).toMatch(/^[A-Za-z0-9-]{20,70}$/);
});

it("does not read the files", () => {
  const file = new File(["%PDF"], "a.pdf");
  const readers = [vi.spyOn(Blob.prototype, "arrayBuffer"), vi.spyOn(Blob.prototype, "text")];
  encodeMultipart(formOf(["file", file]));
  for (const reader of readers) expect(reader).not.toHaveBeenCalled();
});

// The other half is in apple/Shell: `aFormOfTheClientArrivesWhole` has the gateway of the app read this file.
// When the encoding changes on purpose, write the new bytes there.
it("still makes the form that the tests of the Apple app read", async () => {
  vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => array);
  const file = new File(["%PDF-1.7\n\0\r\n--âã\r\n%%EOF\n"], 'Büro "März" 🧾.pdf', {
    type: "application/pdf",
  });
  const { bytes } = await encode(
    formOf(["title", "Rechnung für März"], ["created", "2027-01-02"], ["file", file]),
  );
  const fixture = path.resolve(__dirname, "../../../apple/Shell/Tests/Fixtures/client-form.multipart");
  expect(Buffer.from(bytes).toString()).toBe(readFileSync(fixture).toString());
});
