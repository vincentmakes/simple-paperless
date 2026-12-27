import { screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { api, ApiError } from "@/api/client";
import { makeCorrespondent, makeStoragePath, makeTag, READ_ONLY } from "@/test/fixtures";
import { makeReferenceData, renderWithProviders, type RenderOptions } from "@/test/render";
import EntityPicker from "./EntityPicker";
import TagPicker from "./TagPicker";

vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);
const post = vi.mocked(api.post);
// In braces: a function returned from a hook, as `mockReset` does, runs as its cleanup.
beforeEach(() => {
  post.mockReset();
});

const reference = {
  tags: [makeTag(1, "Invoice"), makeTag(2, "Paid")],
  correspondents: [makeCorrespondent(7, "City Power"), makeCorrespondent(8, "Water Works")],
};
const readOnly: RenderOptions = { reference, bootstrap: { permissions: READ_ONLY } };

describe("TagPicker", () => {
  function setup(initial: number[], options: RenderOptions = { reference }) {
    const onChange = vi.fn();
    function Host() {
      const [value, setValue] = useState(initial);
      return (
        <TagPicker
          value={value}
          onChange={(ids) => {
            onChange(ids);
            setValue(ids);
          }}
        />
      );
    }
    return { onChange, ...renderWithProviders(<Host />, options) };
  }
  const field = () => screen.getByRole("combobox", { name: "Tags" });

  it("adds from the tags not chosen yet, and removes", async () => {
    const { user, onChange, container } = setup([1]);
    await user.click(field());
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Paid4"]);
    await user.click(options[0]);
    expect(onChange).toHaveBeenLastCalledWith([1, 2]);
    await user.click(container.querySelectorAll('[data-icon="close"]')[0]);
    expect(onChange).toHaveBeenLastCalledWith([2]);
  });

  it("paints hex colours only", async () => {
    const tags = [makeTag(1, "Deep", { color: "#1f3a5f" }), makeTag(2, "Odd", { color: "red" })];
    const { user } = setup([], { reference: { tags } });
    await user.click(field());
    const dots = (await screen.findAllByRole("option")).map(
      (option) => getComputedStyle(option.firstElementChild!).backgroundColor,
    );
    expect(dots[0]).toBe("rgb(31, 58, 95)");
    expect(dots[1]).not.toMatch(/^(red|rgb\(255, 0, 0\))$/);
  });

  it("keeps an id it does not know", async () => {
    const { user, onChange } = setup([99]);
    expect(screen.getByText("Unknown (#99)")).toBeInTheDocument();
    await user.click(field());
    await user.click(await screen.findByRole("option", { name: /Invoice/ }));
    expect(onChange).toHaveBeenLastCalledWith([99, 1]);
  });

  it("creates what was typed, reloads the tags and selects it", async () => {
    post.mockResolvedValue(makeTag(30, "Garden"));
    const { user, onChange, referenceData } = setup([1]);
    await user.type(field(), "Garden ");
    await user.click(await screen.findByRole("option", { name: "Create “Garden”" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith([1, 30]));
    expect(post).toHaveBeenCalledWith("/tags", {
      name: "Garden",
      color: expect.stringMatching(/^#[0-9a-f]{6}$/) as string,
    });
    expect(referenceData.refresh).toHaveBeenCalledWith("tags");
  });

  it("leaves the selection alone when creating fails, and says why", async () => {
    post.mockRejectedValue(new ApiError(403, "permission_denied", "x"));
    const { user, onChange } = setup([1]);
    await user.type(field(), "Garden");
    await user.click(await screen.findByRole("option", { name: /Create/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("do not have permission");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not offer to create a name that exists", async () => {
    const { user } = setup([1]);
    await user.type(field(), "invoice");
    expect(await screen.findByText("No matching tags")).toBeInTheDocument();
  });

  it("does not offer to create without the permission", async () => {
    const { user } = setup([], readOnly);
    await user.type(field(), "Garden");
    expect(await screen.findByText("No matching tags")).toBeInTheDocument();
    expect(screen.queryByText(/Create/)).not.toBeInTheDocument();
  });
});

describe("EntityPicker", () => {
  const setup = (value: number | null, options: RenderOptions = { reference }) => {
    const onChange = vi.fn();
    const ui = <EntityPicker kind="correspondents" value={value} onChange={onChange} />;
    return { onChange, ...renderWithProviders(ui, options) };
  };
  const field = () => screen.getByRole("combobox", { name: "Correspondent" });

  it("shows the current one and picks another", async () => {
    const { user, onChange } = setup(7);
    expect(field()).toHaveValue("City Power");
    await user.click(field());
    const list = await screen.findByRole("listbox");
    expect(within(list).getAllByRole("option")).toHaveLength(3);
    await user.click(within(list).getByRole("option", { name: /Water Works/ }));
    expect(onChange).toHaveBeenCalledWith(8);
  });

  it("can be set to none", async () => {
    const { user, onChange } = setup(7);
    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "None" }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("shows none and unknown", () => {
    const view = setup(null);
    expect(field()).toHaveValue("");
    expect(field()).toHaveAttribute("placeholder", "None");
    view.unmount();
    setup(99);
    expect(field()).toHaveValue("Unknown (#99)");
  });

  it("creates and selects a new one, with permission", async () => {
    post.mockResolvedValue(makeCorrespondent(31, "Dentist"));
    const first = setup(null);
    await first.user.type(field(), "Dentist{Enter}");
    await waitFor(() => expect(first.onChange).toHaveBeenCalledWith(31));
    expect(post).toHaveBeenCalledWith("/correspondents", { name: "Dentist" });
    first.unmount();

    const { user } = setup(null, readOnly);
    await user.type(field(), "Dentist");
    expect(await screen.findByText("No matching correspondents")).toBeInTheDocument();
  });
});

describe("EntityPicker for storage paths", () => {
  const storagePaths = [makeStoragePath(11, "Finance/Bank"), makeStoragePath(13, "Home")];
  function setup(value: number | null, options: RenderOptions = {}) {
    const onChange = vi.fn();
    const ui = <EntityPicker kind="storagePaths" value={value} onChange={onChange} />;
    return { onChange, ...renderWithProviders(ui, { reference: { storagePaths }, ...options }) };
  }
  const field = () => screen.getByRole("combobox", { name: "Storage path" });

  it("offers them by full name, and none", async () => {
    const { user, onChange } = setup(11);
    expect(field()).toHaveValue("Finance/Bank");
    await user.click(field());
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["None", "Finance/Bank3", "Home3"]);
    await user.click(options[0]);
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("creates none: a name is not enough for one", async () => {
    const { user } = setup(null);
    await user.type(field(), "Garden");
    expect(await screen.findByText("No matching storage paths")).toBeInTheDocument();
  });

  it("says that the current one is hidden, and leaves it alone", async () => {
    const { user, onChange } = setup(99);
    expect(field()).toHaveValue("Not visible to you");
    await user.click(field());
    await screen.findAllByRole("option");
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue("Not visible to you");
  });

  it("does not call it hidden while the list is still loading", () => {
    setup(99, { referenceData: makeReferenceData({}, { loading: true }) });
    expect(field()).toHaveValue("Loading…");
  });
});
