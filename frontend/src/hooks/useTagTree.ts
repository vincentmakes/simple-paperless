import { tagTree, type TagTree } from "@/lib/tagTree";
import { useAuth, useBootstrap } from "./useAuth";
import { useReferenceData } from "./useReferenceData";

/** The tags as a tree; see `TagTree` for what it knows. */
export const useTagTree = (): TagTree => tagTree(useReferenceData().tags);

const UNKNOWN: readonly number[] = [];

/**
 * The tags that put a document in the inbox, the one definition of it; ask `isInInbox` with them.
 * Empty for a user who may not see tags: nothing about the inbox can be offered then. The same
 * tags give the same array.
 */
export function useInboxTagIds(): readonly number[] {
  const { inbox } = useTagTree();
  const { can } = useAuth();
  return can("view_tag") ? inbox : UNKNOWN;
}

/**
 * The tag that asks an AI tool to analyse a document again, which whoever runs the app sets by its
 * name. `null`: none is set, there is no such tag, or this user may not see it. Nothing of
 * it is offered then.
 */
export function useRescanTagId(): number | null {
  const { rescan_tag: name } = useBootstrap();
  const { tags } = useReferenceData();
  const { can } = useAuth();
  if (!name || !can("view_tag")) return null;
  const tag =
    tags.find((tag) => tag.name === name) ??
    tags.find((tag) => tag.name.toLowerCase() === name.toLowerCase());
  return tag?.id ?? null;
}
