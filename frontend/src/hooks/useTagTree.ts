import { tagTree, type TagTree } from "@/lib/tagTree";
import { useReferenceData } from "./useReferenceData";

/** The tags as a tree; see `TagTree` for what it knows. */
export const useTagTree = (): TagTree => tagTree(useReferenceData().tags);
