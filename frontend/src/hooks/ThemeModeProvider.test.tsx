import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setSystemDark } from "@/test/matchMedia";
import { surface } from "@/theme";
import ThemeModeProvider from "./ThemeModeProvider";
import { useThemeMode } from "./useThemeMode";

function Probe() {
  const { mode, preference, setPreference } = useThemeMode();
  return <button onClick={() => setPreference("light")}>{`${preference}/${mode}`}</button>;
}
const mount = () => render(<ThemeModeProvider><Probe /></ThemeModeProvider>);

it("follows the system until something is chosen, then remembers the choice", async () => {
  const meta = document.head.appendChild(document.createElement("meta"));
  meta.name = "theme-color";
  const view = mount();
  expect(screen.getByRole("button")).toHaveTextContent("system/light");
  act(() => setSystemDark(true));
  expect(screen.getByRole("button")).toHaveTextContent("system/dark");
  expect(meta.content).toBe(surface.dark.paper);
  await userEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("button")).toHaveTextContent("light/light");
  expect(meta.content).toBe(surface.light.paper);
  view.unmount();
  mount();
  expect(screen.getByRole("button")).toHaveTextContent("light/light");
  meta.remove();
});

it("ignores a stored value it does not know", () => {
  localStorage.setItem("simplepaperless.theme", '{"mode":"sepia"}');
  mount();
  expect(screen.getByRole("button")).toHaveTextContent("system/light");
});
