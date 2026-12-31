import { act, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/api/client";
import i18n, { setLanguage, SUPPORTED_LANGUAGES } from "@/i18n";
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
  expect(screen.getByText("3.6.3")).toBeInTheDocument();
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

describe("the language", () => {
  afterEach(() => act(() => setLanguage("en")));

  // Names come from the language files: a pull request that adds or renames a language does not run
  // this test, so it may not depend on them.
  it("can be any that the app has, English first, each by its own name", async () => {
    const { user } = renderWithProviders(<SettingsPage />);
    await user.click(screen.getByRole("combobox", { name: "Display language" }));
    const options = within(await screen.findByRole("listbox")).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(SUPPORTED_LANGUAGES.map((l) => l.label));
    expect(options[0]).toHaveTextContent("English");
    expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual(
      expect.arrayContaining(["en", "fr", "de", "it", "es", "pt-PT", "zh-CN", "ko"]),
    );
  });

  it("changes at once, and is remembered", async () => {
    const german = SUPPORTED_LANGUAGES.find((l) => l.code === "de")!.label;
    const { user } = renderWithProviders(<SettingsPage />);
    await user.click(screen.getByRole("combobox", { name: "Display language" }));
    await user.click(await screen.findByRole("option", { name: german }));
    // By any name: its label is German then.
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveTextContent(german));
    expect(i18n.resolvedLanguage).toBe("de");
    expect(document.documentElement.lang).toBe("de");
    expect(localStorage.getItem("simplepaperless.language")).toBe("de");
  });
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
