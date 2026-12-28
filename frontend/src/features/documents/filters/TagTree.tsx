import { useCallback } from "react";
import { useTagTree } from "@/hooks/useTagTree";
import { searchTags, type TagNode } from "@/lib/tagTree";
import type { OptionListProps } from "./OptionList";
import OptionTree from "./OptionTree";

/**
 * The tags inside their parents. Each has a tick of its own and stands for nothing but itself:
 * a document has the parents of its tags as well, so a parent finds what is below it anyway.
 */
export default function TagTree({ selected, onChange, ...rest }: Omit<OptionListProps, "options">) {
  const tree = useTagTree();
  const holdsBelow = useCallback(
    ({ tag }: TagNode) => tree.below(tag.id).some((id) => selected.includes(id)),
    [tree, selected],
  );
  return (
    <OptionTree
      {...rest}
      tree={tree.roots}
      count={tree.nodes.length}
      search={searchTags}
      holdsTick={(node) => selected.includes(node.tag.id) || holdsBelow(node)}
      opensItself={holdsBelow}
      row={({ tag }) => ({
        color: tag.color,
        count: tag.document_count,
        checked: selected.includes(tag.id),
        onChange: (on) => onChange(on ? [...selected, tag.id] : selected.filter((id) => id !== tag.id)),
      })}
    />
  );
}
