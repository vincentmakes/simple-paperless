import { makeTag, NESTED_TAGS } from "@/test/fixtures";
import type { Tag } from "@/types";
import { inboxFirst, isInInbox, searchTags, tagTree, type TagNode } from "./tagTree";

const [INBOX, BANK, HOME, MONEY, TAXES, TAX_2025] = [1, 2, 3, 20, 21, 22];
const tree = tagTree(NESTED_TAGS);
const outline = (nodes: readonly TagNode[], indent = ""): string[] =>
  nodes.flatMap((n) => [indent + n.label, ...outline(n.children, `${indent}  `)]);
/** A tag in the next, `length` levels deep, with ids from `first` on. */
const chain = (length: number, first: number): Tag[] =>
  Array.from({ length }, (_, i) => makeTag(first + i, `C${first + i}`, { parent: i ? first + i - 1 : null }));

it("puts each tag below its parent, inbox tags first and the rest as the list is sorted", () => {
  expect(outline(tree.roots)).toEqual(["Inbox", "Home", "Money", "  Bank", "  Taxes", "    Tax 2025"]);
  expect(tree.node(TAX_2025)).toMatchObject({ key: "/22", fullName: "Money › Taxes › Tax 2025" });
  expect(tree.nested).toBe(true);
  expect([tree.above(TAX_2025), tree.below(MONEY)]).toEqual([[MONEY, TAXES], [BANK, TAX_2025, TAXES]]);
});

it("is the plain list without parents", () => {
  const flat = NESTED_TAGS.map((tag) => ({ ...tag, parent: null }));
  expect(tagTree(flat).nested).toBe(false);
  expect(tagTree(flat).nodes.map(({ tag }) => tag)).toEqual(inboxFirst(flat));
});

it("has a tag at the top whose parent is not in the list", () => {
  const orphan = tagTree([makeTag(1, "Seen", { parent: 99 }), makeTag(2, "Below", { parent: 1 })]);
  expect(outline(orphan.roots)).toEqual(["Seen", "  Below"]);
  expect(tagTree([makeTag(1, "Seen", { parent: 99 })]).nested).toBe(false);
  // A document can have that parent all the same, and is not to be listed under it as well.
  expect(orphan.deepest([99, 1])).toEqual([1]);
});

it("survives a circle", () => {
  const circle = tagTree([makeTag(1, "a", { parent: 2 }), makeTag(2, "b", { parent: 1 }), makeTag(3, "c", { parent: 1 })]);
  expect(circle.nodes.map(({ tag }) => tag.id).sort()).toEqual([1, 2, 3]);
});

it("moves a branch with an inbox tag to the front, for its sake", () => {
  const tags = [makeTag(1, "A"), makeTag(2, "New", { parent: 3, is_inbox_tag: true }), makeTag(3, "Z")];
  expect(outline(tagTree(tags).roots)).toEqual(["Z", "  New", "A"]);
});

it("sorts parents before what is below them, and unknown tags last", () => {
  expect(tree.sort([99, BANK, TAX_2025, HOME, TAXES, INBOX, MONEY])).toEqual([
    INBOX, HOME, MONEY, BANK, TAXES, TAX_2025, 99,
  ]);
});

it("finds the deepest of some tags, one in each branch", () => {
  expect(tree.deepest([MONEY, BANK])).toEqual([BANK]);
  expect(tree.deepest([MONEY, TAX_2025, TAXES, BANK, HOME])).toEqual([TAX_2025, BANK, HOME]);
  expect(tree.deepest([MONEY])).toEqual([MONEY]);
  // The step between is missing on the document.
  expect(tree.deepest([MONEY, TAX_2025])).toEqual([TAX_2025]);
  expect(tree.deepest([99])).toEqual([99]);
});

it.each([
  ["a child brings all above it", [HOME], { add: [TAX_2025] }, [HOME, MONEY, TAXES, TAX_2025]],
  ["a parent takes all below it along", [HOME, MONEY, BANK, TAXES], { remove: [MONEY] }, [HOME]],
  ["a child goes alone", [MONEY, BANK], { remove: [BANK] }, [MONEY]],
  ["what is added wins", [MONEY, TAXES], { remove: [MONEY], add: [BANK] }, [MONEY, BANK]],
  ["unknown ones stay", [99], { add: [HOME] }, [99, HOME]],
])("changes the tags of a document: %s", (_, current, change, expected) => {
  expect(tree.change(current, change)).toEqual(expected);
});

it("allows as parent what keeps to five levels, counting what is below the tag", () => {
  const deep = tagTree([...chain(5, 10), ...chain(2, 30), makeTag(40, "Alone")]);
  const ids = (id: number | null) => deep.parentsFor(id).map(({ tag }) => tag.id);
  expect(ids(null)).toEqual([10, 11, 12, 13, 30, 31, 40]);
  // 31 comes along.
  expect(ids(30)).toEqual([10, 11, 12, 40]);
  // Neither itself nor below it; and three levels under it leave room for one above.
  expect(ids(11)).toEqual([10, 30, 40]);
});

it("searches, and keeps the way to a match and all below it", () => {
  expect(outline(searchTags(tree.roots, "TAXES"))).toEqual(["Money", "  Taxes", "    Tax 2025"]);
  expect(searchTags(tree.roots, "x y")).toEqual([]);
});

it("knows what goes with the inbox tags, and takes no other tag for it", () => {
  const nested = tagTree([
    ...NESTED_TAGS,
    makeTag(30, "Scanned", { parent: INBOX }),
    makeTag(31, "To check", { is_inbox_tag: true, parent: MONEY }),
  ]);
  expect(nested.inbox).toEqual([INBOX, 31]);
  expect([isInInbox([HOME, 31], nested.inbox), isInInbox([HOME, 30], nested.inbox)]).toEqual([true, false]);
  // Home is gone as well, but somebody else has removed it.
  expect(nested.goneWithInbox([HOME, INBOX, 30, MONEY, 31], [MONEY])).toEqual([INBOX, 30, 31]);
  expect(nested.goneWithInbox([INBOX, 30], [INBOX, 30])).toEqual([]);
});
