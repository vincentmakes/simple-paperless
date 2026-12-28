import { loginPath, safeReturnPath, signOnPath } from "./returnPath";

it.each(["/documents", "/documents/41?q=bill#x", "/manage/tags"])("accepts %s", (path) => {
  expect(safeReturnPath(path)).toBe(path);
});

it.each([
  null,
  "",
  "documents",
  "https://evil.example",
  "//evil.example",
  "/\\evil.example",
  "/x/..//evil.example",
  "/\t/evil.example",
  "javascript:alert(1)",
  "/",
  "/login?next=/documents",
  `/${"a".repeat(3000)}`,
])("refuses %j", (path) => {
  expect(safeReturnPath(path)).toBeNull();
});

it("builds the sign-in address", () => {
  expect(loginPath("/documents/4?q=a b")).toBe("/login?next=%2Fdocuments%2F4%3Fq%3Da%2520b");
  expect(loginPath("/")).toBe("/login");
  expect(loginPath(null)).toBe("/login");
});

it.each([
  ["/documents/4?q=a#x", "/sign-on?to=%2Fdocuments%2F4%3Fq%3Da%23x"],
  ["/login?next=%2Fmanage%2Ftags%3Fq%3Da", "/sign-on?to=%2Fmanage%2Ftags%3Fq%3Da"],
  ["/login?next=https%3A%2F%2Fevil.example", "/sign-on"],
  ["/login", "/sign-on"],
  ["/", "/sign-on"],
])("leads from %s through a sign-on by %s", (path, address) => {
  expect(signOnPath(path)).toBe(address);
});
