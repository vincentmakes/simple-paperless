import { screen } from "@testing-library/react";
import { ApiError } from "@/api/client";
import { makeBootstrap } from "@/test/fixtures";
import { renderWithProviders } from "@/test/render";
import SettingsPage from "./SettingsPage";

it("switches the theme and remembers it", async () => {
  const { user } = renderWithProviders(<SettingsPage />);
  expect(screen.getByRole("button", { name: "System" })).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "Dark" }));
  expect(screen.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  expect(document.documentElement.style.colorScheme).toBe("dark");
  // Choosing the chosen one again does not unset it.
  await user.click(screen.getByRole("button", { name: "Dark" }));
  expect(localStorage.getItem("simplepaperless.theme")).toBe('{"mode":"dark"}');
});

it("lists the versions, the server and the user", () => {
  renderWithProviders(<SettingsPage />);
  expect(screen.getByText("0.0.0-test")).toBeInTheDocument();
  expect(screen.getByText("2.20.0")).toBeInTheDocument();
  expect(screen.getByText("Alex Doe (alex)")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "paperless.example.com" })).toHaveAttribute(
    "href",
    "https://paperless.example.com",
  );
  expect(screen.getByRole("link", { name: "Open-source licences" })).toHaveAttribute(
    "href",
    "/licences.txt",
  );
  expect(screen.getByRole("combobox", { name: "Display language" })).toHaveTextContent("English");
  expect(document.title).toBe("Settings · Simple Paperless");
});

it("copes with an unknown server version", () => {
  const paperless = { ...makeBootstrap().paperless, version: null };
  renderWithProviders(<SettingsPage />, { bootstrap: { paperless } });
  expect(screen.getByText("Unknown")).toBeInTheDocument();
});

it("signs out, and says so when that failed", async () => {
  const logout = vi.fn(async () => {
    throw new ApiError(0, "network_error", "x");
  });
  const { user } = renderWithProviders(<SettingsPage />, { auth: { logout } });
  await user.click(screen.getByRole("button", { name: "Sign out" }));
  expect(logout).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole("alert")).toHaveTextContent("cannot be reached");
});
