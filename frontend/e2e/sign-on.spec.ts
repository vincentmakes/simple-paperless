import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, listReady, openList, test as base } from "./fixtures";

const listen = async (handler: http.RequestListener) => {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
};

const CALLBACK = "/oauth2/callback?code=1";

/**
 * An authenticating proxy in front of the gateway, with its login page on another origin, from which
 * it comes back through an address of its own on the host of the app, as many do. A real
 * server, because the point is what the browser makes of a redirect, and what the service worker
 * leaves to the network.
 */
async function startSignOn(gateway: string) {
  const { hostname, port } = new URL(gateway);
  let expired = false;
  /** The query of the `/sign-on` page that was sent to the login: where the callback goes back to. */
  let signOnQuery = "";
  /** Addresses of the pages that were asked for here, and not answered by the service worker. */
  const pages: string[] = [];
  const login = await listen((request, response) => {
    if (request.url === "/accept") {
      response.writeHead(302, { Location: app.url + CALLBACK }).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end('<a href="/accept">Log in</a>');
  });
  const app = await listen((request, response) => {
    const { method, headers, url: path = "/" } = request;
    // A path on this host and nothing else: no `//host`, no full address.
    if (!/^\/(?!\/)/.test(path)) {
      response.writeHead(400).end();
      return;
    }
    if (headers["sec-fetch-mode"] === "navigate") pages.push(path);
    if (path === CALLBACK) {
      expired = false;
      response.writeHead(302, { Location: `/sign-on?${signOnQuery}` }).end();
      return;
    }
    if (expired) {
      const [pathname, query = ""] = path.split("?", 2);
      if (pathname === "/sign-on") signOnQuery = query;
      response.writeHead(302, { Location: `${login.url}/` }).end();
      return;
    }
    const upstream = http.request({ hostname, port, path, method, headers }, (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    });
    upstream.on("error", () => response.destroy());
    request.pipe(upstream);
  });
  return {
    url: app.url,
    loginUrl: login.url,
    pages,
    expire: () => void (expired = true),
    close: () => {
      app.close();
      login.close();
    },
  };
}

/** The app is opened through the sign-on instead of at the gateway. */
const test = base.extend<{ signOn: Awaited<ReturnType<typeof startSignOn>> }>({
  signOn: async ({ browserName: _ }, provide, { project }) => {
    const signOn = await startSignOn(project.use.baseURL ?? "");
    await provide(signOn);
    signOn.close();
  },
  baseURL: async ({ signOn }, provide) => provide(signOn.url),
});

test("offers to sign on again once a sign-on in front has expired, and comes back", async ({
  page,
  signOn,
}) => {
  await openList(page);
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto("/documents?tags_any=2");
  await listReady(page);
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  const address = page.url();

  signOn.expire();
  signOn.pages.length = 0;
  // The service worker answers a reload, so that the sign-on never sees it.
  await page.reload();
  const notice = page.getByRole("alertdialog", { name: "Your sign-on has expired" });
  await expect(notice).toBeVisible();
  await expect(page.getByText("The server cannot be reached.")).toHaveCount(0);
  expect(signOn.pages).toEqual([]);
  expect(page.url()).toBe(address);

  await notice.getByRole("button", { name: "Sign on again" }).click();
  await page.waitForURL(`${signOn.loginUrl}/**`);
  const way = `/sign-on?to=${encodeURIComponent("/documents?tags_any=2")}`;
  expect(signOn.pages).toEqual([way]);

  await page.getByRole("link", { name: "Log in" }).click();
  await listReady(page);
  expect(page.url()).toBe(address);
  expect(signOn.pages).toEqual([way, CALLBACK, way]);
  await expect(notice).toHaveCount(0);
});
