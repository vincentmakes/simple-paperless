import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

export { expect };

/** What AG Grid says itself. In a production build this is the number of an error and a link. */
const GRID_MESSAGE = /^AG Grid\b/;

/**
 * Every test also fails on an uncaught error, on a Content-Security-Policy violation and on any message
 * of AG Grid, which goes on after an unknown option or a module that is missing, without what was asked for.
 */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ context }, use) => {
      const problems: string[] = [];
      context.on("weberror", (error) => problems.push(`uncaught: ${error.error().stack}`));
      context.on("console", (message) => {
        if (/content security policy/i.test(message.text())) problems.push(message.text());
        if (GRID_MESSAGE.test(message.text())) problems.push(message.text());
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export async function signIn(page: Page, user = "demo", password = user): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Username").fill(user);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** The list is there, complete and with documents in it. */
export async function listReady(page: Page): Promise<void> {
  await expect(page.getByText(/^[1-9][\d,]* documents?$/)).toBeVisible();
}

/** Signed in and looking at the list. `search` is the part of the address after `?`. */
export async function openList(page: Page, { user = "demo", search = "" } = {}): Promise<void> {
  await signIn(page, user);
  await listReady(page);
  if (search) {
    await page.goto(`/documents?${search}`);
    await listReady(page);
  }
}

/** Resolves once the service worker has stored the app shell and is active. */
export const shellStored = (page: Page) =>
  page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    if (active?.state === "activated") return;
    await new Promise<void>((resolve) =>
      active?.addEventListener("statechange", () => active.state === "activated" && resolve()),
    );
  });

type StandInHandler = (
  path: string,
  request: http.IncomingMessage,
  response: http.ServerResponse,
) => void;

/** A server of a test's own, on a free port of this machine. `handler` is given paths only. */
export async function startStandIn(handler: StandInHandler) {
  const server = http.createServer((request, response) => {
    const { url: path = "/" } = request;
    // A path on this host and nothing else: no `//host`, no full address.
    if (!/^\/(?!\/)/.test(path)) {
      response.writeHead(400).end();
      return;
    }
    handler(path, request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** A name no other test, and no other run against the same server, uses. */
export const unique = (name: string) =>
  `${name} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * The shorter side of a control, to a tenth of a pixel: the browser computes a box from its edges, in
 * single precision, so that a control of 44 px can come out as 43.99997.
 */
export async function touchSize(control: Locator): Promise<number> {
  const { width, height } = (await control.boundingBox())!;
  return Math.round(Math.min(width, height) * 10) / 10;
}

/** Left out of the pictures `colourOf` takes: the open preview lies over the right half of the list. */
const WITHOUT_PANEL = '[aria-label="Document preview"] { visibility: hidden !important; }';

/**
 * The colour a part of a row has on the screen, whichever of the layers over and under it paints it.
 * It is taken near the top left corner, where there is neither text nor a border.
 */
export async function colourOf(page: Page, part: Locator): Promise<string> {
  const { x, y } = (await part.boundingBox())!;
  const clip = { x: Math.round(x) + 6, y: Math.round(y) + 4, width: 1, height: 1 };
  const png = (await page.screenshot({ clip, style: WITHOUT_PANEL })).toString("base64");
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(1, 1).getContext("2d")!;
    context.drawImage(picture, 0, 0);
    return context.getImageData(0, 0, 1, 1).data.slice(0, 3).join(" ");
  }, png);
}

/** A one-page PDF that says `text`. */
export function makePdf(text: string): Buffer {
  const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R " +
      "/Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

/** The first page is drawn: a canvas with a size and something other than white on it. */
export async function expectRenderedPdf(page: Page): Promise<void> {
  const canvas = page.locator("canvas").first();
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((node) => {
        const { width, height } = node as HTMLCanvasElement;
        if (width === 0 || height === 0) return "no size";
        const context = (node as HTMLCanvasElement).getContext("2d");
        const pixels = context?.getImageData(0, 0, width, height).data ?? [];
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] > 0 && pixels[i] + pixels[i + 1] + pixels[i + 2] < 600) return "drawn";
        }
        return "blank";
      }),
    )
    .toBe("drawn");
}
