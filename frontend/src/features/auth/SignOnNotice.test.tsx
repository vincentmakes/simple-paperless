import { screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { api } from "@/api/client";
import { renderWithProviders } from "@/test/render";
import SignOnNotice from "./SignOnNotice";

// The real client: the notice hangs on what it makes of an answer.
const expired = async () =>
  new Response("<html>Log in</html>", { headers: { "Content-Type": "text/html" } });
const answer = vi.fn(expired);
const assign = vi.fn();
beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", answer);
  await gatewayAnswers();
  vi.stubGlobal("location", {
    origin: "http://localhost",
    pathname: "/documents/4",
    search: "?query=a b&tags_any=2",
    hash: "#notes",
    assign,
  });
});
afterEach(() => vi.unstubAllGlobals());

/** The sign-on is back; the client reports the next time it runs out. */
async function gatewayAnswers() {
  answer.mockResolvedValueOnce(new Response("{}"));
  await api.get("/documents");
}
const request = () => act(() => api.get("/documents").catch(() => {}));
const notice = () => screen.findByRole("alertdialog", { name: "Your sign-on has expired" });

it("appears when the sign-on has expired, and leaves the page alone", async () => {
  renderWithProviders(<SignOnNotice />);
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  await request();
  expect(await notice()).toHaveAccessibleDescription(/has to be renewed/);
  expect(assign).not.toHaveBeenCalled();
});

it("stays away from a 401 whose body a proxy has replaced", async () => {
  renderWithProviders(<SignOnNotice />);
  answer.mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }));
  await request();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

it("is not answered by someone who is typing", async () => {
  const { user } = renderWithProviders(<SignOnNotice />);
  await request();
  await notice();
  await user.keyboard("a {Enter}");
  expect(assign).not.toHaveBeenCalled();
  expect(await notice()).toBeInTheDocument();
});

it("goes away until the sign-on is back and runs out again", async () => {
  const { user } = renderWithProviders(<SignOnNotice />);
  await request();
  await notice();
  await user.click(screen.getByRole("button", { name: "Not now" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(assign).not.toHaveBeenCalled();
  await request();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  await gatewayAnswers();
  await request();
  expect(await notice()).toBeInTheDocument();
});

it("signs on again by a real navigation that knows the way back", async () => {
  const { user } = renderWithProviders(<SignOnNotice />);
  await request();
  await notice();
  await user.click(screen.getByRole("button", { name: "Sign on again" }));
  expect(assign.mock.calls).toEqual([
    [`/sign-on?to=${encodeURIComponent("/documents/4?query=a%20b&tags_any=2#notes")}`],
  ]);
});
