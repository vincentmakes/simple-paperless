export interface EncodedForm {
  body: Blob;
  /** With the boundary, without which nobody can read the body. */
  contentType: string;
}

/** As browsers do it. Both gateways read the names as they come, so they are the same as from a browser. */
const escapeName = (name: string) =>
  name.replace(/\n/g, "%0A").replace(/\r/g, "%0D").replace(/"/g, "%22");

const normalize = (text: string) => text.replace(/\r\n|\r|\n/g, "\r\n");

/** No text or file contains 128 random bits by chance, so nothing has to be searched for it. */
function newBoundary(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `----SimplePaperless${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The `multipart/form-data` body that a browser would make of a form, for where no browser sends it: see
 * `stageBody` in `nativeShell.ts`. The files in it are referred to and not read, whatever their size.
 */
export function encodeMultipart(form: FormData): EncodedForm {
  const boundary = newBoundary();
  const parts: BlobPart[] = [];
  form.forEach((value, name) => {
    const head = `--${boundary}\r\nContent-Disposition: form-data; name="${escapeName(normalize(name))}"`;
    if (typeof value === "string") {
      parts.push(`${head}\r\n\r\n${normalize(value)}\r\n`);
    } else {
      const type = value.type || "application/octet-stream";
      parts.push(
        `${head}; filename="${escapeName(value.name)}"\r\nContent-Type: ${type}\r\n\r\n`,
        value,
        "\r\n",
      );
    }
  });
  parts.push(`--${boundary}--\r\n`);
  return { body: new Blob(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}
