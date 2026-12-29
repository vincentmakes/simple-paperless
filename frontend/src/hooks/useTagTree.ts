import { tagTree, type TagTree } from "@/lib/tagTree";
import { useAuth } from "./useAuth";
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
