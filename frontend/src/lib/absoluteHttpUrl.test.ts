import { absoluteHttpUrl } from "./absoluteHttpUrl";

it.each(["https://idp.example/authorize?state=a%20b", "http://127.0.0.1:8113/authorize"])(
  "accepts %s",
  (url) => expect(absoluteHttpUrl(url)).toBe(url),
);

it.each([
  "",
  "/login",
  "//idp.example/authorize",
  "idp.example/authorize",
  "javascript:alert(1)",
  "data:text/html,x",
])("refuses %j", (url) => expect(absoluteHttpUrl(url)).toBeNull());
