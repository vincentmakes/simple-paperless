import { screen } from "@testing-library/react";
import type { Permission } from "@/types";
import { ALL_PERMISSIONS, makeTag } from "@/test/fixtures";
import { renderWithProviders } from "@/test/render";
import { useRescanTagId } from "./useTagTree";

const Host = () => <p>{String(useRescanTagId())}</p>;
const TAGS = [makeTag(1, "AI-Process"), makeTag(2, "ai-process"), makeTag(3, "Bank")];

it.each<[string, string, Permission[], number | null]>([
  ["the exact name first", "ai-process", ALL_PERMISSIONS, 2],
  ["any case otherwise", "BANK", ALL_PERMISSIONS, 3],
  ["none if none is set", "", ALL_PERMISSIONS, null],
  ["none if there is no such tag", "ai", ALL_PERMISSIONS, null],
  ["none for someone who may not see tags", "Bank", ["view_document"], null],
])("finds the tag for the AI tool: %s", (_, rescan_tag, permissions, expected) => {
  renderWithProviders(<Host />, { bootstrap: { rescan_tag, permissions }, reference: { tags: TAGS } });
  expect(screen.getByText(String(expected))).toBeInTheDocument();
});
