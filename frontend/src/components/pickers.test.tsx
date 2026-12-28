import { screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { api, ApiError } from "@/api/client";
import { makeCorrespondent, makeStoragePath, makeTag, NESTED_TAGS, READ_ONLY } from "@/test/fixtures";
import { makeReferenceData, renderWithProviders, type RenderOptions } from "@/test/render";
import EntityPicker from "./EntityPicker";
import TagAdder from "./TagAdder";
import TagParentPicker from "./TagParentPicker";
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
  function setup(initial: number[], options: RenderOptions = { reference }, purpose?: "remove") {
    const onChange = vi.fn();
    function Host() {
      const [value, setValue] = useState(initial);
      return (
        <TagPicker
          value={value}
          purpose={purpose}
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

describe("pickers of nested tags", () => {
  const nested = { reference: { tags: NESTED_TAGS } };
  const [INBOX, BANK, HOME, MONEY, TAXES, TAX_2025] = [1, 2, 3, 20, 21, 22];
  const optionNames = async () => (await screen.findAllByRole("option")).map((o) => o.textContent!.replace(/\d$/, ""));
  function setup(initial: number[], purpose?: "remove") {
    const onChange = vi.fn();
    function Host() {
      const [value, setValue] = useState(initial);
      const change = (ids: number[]) => {
        onChange(ids);
        setValue(ids);
      };
      return <TagPicker value={value} purpose={purpose} onChange={change} />;
    }
    return { onChange, ...renderWithProviders(<Host />, nested) };
  }
  const field = () => screen.getByRole("combobox", { name: "Tags" });
  const pick = async (user: ReturnType<typeof setup>["user"], name: RegExp) => {
    await user.click(field());
    await user.click(await screen.findByRole("option", { name }));
  };
  const takeOff = (user: ReturnType<typeof setup>["user"], name: string) =>
    user.click(screen.getByText(name).closest(".MuiChip-root")!.querySelector('[data-icon="close"]')!);

  it("lists each tag below its parent, and the way to it while searching", async () => {
    const { user } = setup([]);
    await user.click(field());
    expect(await optionNames()).toEqual([
      "Inbox", "Home", "Money", "Money › Bank", "Money › Taxes", "Money › Taxes › Tax 2025",
    ]);
    // Seen it is only moved in; the way is there for a screen reader.
    const way = () => within(screen.getByRole("option", { name: /Bank/ })).getByText("Money ›");
    expect(way()).toHaveStyle({ position: "absolute", width: "1px" });
    await user.type(field(), "bank");
    expect(way()).not.toHaveStyle({ position: "absolute" });
  });

  it("brings the tags above along, and says so", async () => {
    const { user, onChange } = setup([HOME]);
    await pick(user, /Tax 2025/);
    expect(onChange).toHaveBeenLastCalledWith([HOME, MONEY, TAXES, TAX_2025]);
    expect(screen.getByText("Also added, as the tags above it: Money, Taxes")).toBeVisible();
  });

  it("takes the tags below along, and says so", async () => {
    const { user, onChange } = setup([MONEY, BANK, HOME]);
    await takeOff(user, "Money");
    expect(onChange).toHaveBeenLastCalledWith([HOME]);
    expect(screen.getByText("Also removed, as the tag below it: Bank")).toBeVisible();
  });

  it("works the other way round for tags to take away", async () => {
    const { user, onChange } = setup([], "remove");
    await pick(user, /Taxes(?! ›)/);
    expect(onChange).toHaveBeenLastCalledWith([TAXES, TAX_2025]);
    expect(screen.getByText("Also removed, as the tag below it: Tax 2025")).toBeVisible();
    await user.keyboard("{Escape}");
    // Without it the one above cannot go either: that would take this one along.
    await takeOff(user, "Tax 2025");
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.getByText("Also kept, as the tag above it: Taxes")).toBeVisible();
  });

  it("offers one more tag, below what is chosen by its whole name", async () => {
    const onAdd = vi.fn();
    const { user } = renderWithProviders(<TagAdder chosen={[INBOX, MONEY]} onAdd={onAdd} onClose={() => {}} label="Add tag" />, nested);
    await user.click(screen.getByRole("combobox"));
    expect(await optionNames()).toEqual(["Home", "Money › Bank", "Money › Taxes", "Money › Taxes › Tax 2025"]);
    expect(within(screen.getByRole("option", { name: /Bank/ })).getByText("Money ›")).toBeVisible();
  });

  describe("for the parent", () => {
    const parents = (tagId: number | null, value: number | null = null) => {
      const onChange = vi.fn();
      const view = renderWithProviders(<TagParentPicker tagId={tagId} value={value} onChange={onChange} />, nested);
      return { ...view, onChange, input: screen.getByRole("combobox", { name: "Parent tag" }) };
    };

    it("offers neither the tag itself nor what is below it", async () => {
      const { user, input, onChange } = parents(TAXES, MONEY);
      expect(input).toHaveValue("Money");
      await user.click(input);
      expect(await optionNames()).toEqual(["None", "Inbox", "Home", "Money", "Money › Bank"]);
      await user.click(screen.getByRole("option", { name: "None" }));
      expect(onChange).toHaveBeenCalledWith(null);
    });

    it("keeps one that the user may not see until another is picked", async () => {
      const { user, input, onChange } = parents(HOME, 77);
      expect(input).toHaveValue("Unknown (#77)");
      await user.click(input);
      await user.click(await screen.findByRole("option", { name: /Money(?! ›)/ }));
      expect(onChange).toHaveBeenCalledWith(MONEY);
    });
  });
});
