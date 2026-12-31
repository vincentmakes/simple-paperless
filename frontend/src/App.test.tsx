import { act, render, screen } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import i18n from "@/i18n";
import App from "./App";

vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);

it("shows that it is busy while a language loads, then the page", async () => {
  vi.mocked(api.get).mockRejectedValue(new ApiError(401, "not_authenticated", "x"));
  const loaded: (() => void)[] = [];
  const notYet = vi.spyOn(i18n, "hasLoadedNamespace").mockReturnValue(false);
  const load = vi.spyOn(i18n, "loadNamespaces").mockImplementation((_, callback) => {
    loaded.push(() => callback?.(null, i18n.t));
    return Promise.resolve();
  });

  const { container } = render(<App />);
  // Without a name: there is no language yet to give it one.
  expect(container.querySelector('[role="progressbar"]')).toBeInTheDocument();
  expect(api.get).not.toHaveBeenCalled();

  notYet.mockRestore();
  load.mockRestore();
  await act(async () => loaded.forEach((done) => done()));
  expect(await screen.findByLabelText("Username")).toBeInTheDocument();
});
