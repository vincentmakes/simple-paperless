import type { RouteObject } from "react-router";
import { routes } from "@/routes";
import { APP_ADDRESSES } from "./appAddresses";

const answered = (address: string) => APP_ADDRESSES.some((pattern) => pattern.test(address));

/** The full path of every page; a layout has none of its own. */
function pathsOf(list: RouteObject[], parent = ""): string[] {
  return list.flatMap(({ index, path, children = [] }) => {
    const full = path?.startsWith("/") ? path : [parent, path].filter(Boolean).join("/");
    return [...(index || path ? [full || "/"] : []), ...pathsOf(children, full)];
  });
}

const paths = pathsOf(routes);
/** Not pages of the app: whatever is unknown, and the way back from a sign-on. */
const LEFT_TO_THE_NETWORK = ["*", "/sign-on"];
const pages = paths.filter((path) => !LEFT_TO_THE_NETWORK.includes(path));

it("finds the routes", () => {
  expect(paths).toEqual(expect.arrayContaining(["/", "/login", "/documents/:id", ...LEFT_TO_THE_NETWORK]));
});

it.each(pages)("answers %s from the stored app", (path) => {
  const filled = path.replace(/:\w+\??/g, "4");
  const addresses = [filled, `${filled}?query=a`];
  // An optional part may be missing.
  if (path.endsWith("?")) addresses.push(path.replace(/\/:\w+\?$/, ""));
  expect(addresses.filter((address) => !answered(address))).toEqual([]);
});

it.each([
  "/sign-on",
  "/sign-on?to=%2Fdocuments",
  "/api/v1/documents",
  "/api/v1/auth/sso/callback?code=x&state=y",
  "/licences.txt",
  "/oauth2/callback?code=1",
  "/outpost.goauthentik.io/callback",
  "/cdn-cgi/access/authorized",
  "/login-callback",
  "/login/callback",
  "/documents-of-someone-else",
])("leaves %s to the network", (address) => {
  expect(answered(address)).toBe(false);
});
