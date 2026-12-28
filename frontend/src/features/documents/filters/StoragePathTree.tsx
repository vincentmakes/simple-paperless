import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { checkState } from "@/components/grid/selection";
import { buildStoragePathTree, searchTree, type StoragePathNode } from "@/lib/storagePathTree";
import type { StoragePath } from "@/types";
import type { OptionListProps } from "./OptionList";
import OptionTree from "./OptionTree";

export interface StoragePathTreeProps extends Omit<OptionListProps, "options"> {
  paths: readonly StoragePath[];
}

/**
 * The storage paths as folders with checkboxes. A folder stands for everything
 * below it, so a folder is never a filter of its own: what is selected are ids.
 * During a search it stands for what the search shows of it.
 */
export default function StoragePathTree({ paths, selected, onChange, ...rest }: StoragePathTreeProps) {
  const { t, i18n } = useTranslation("documents");
  const tree = useMemo(
    () => buildStoragePathTree(paths, i18n.resolvedLanguage),
    [paths, i18n.resolvedLanguage],
  );
  const chosen = useMemo(() => new Set(selected), [selected]);
  const stateOf = useCallback(({ ids }: StoragePathNode) => checkState(ids, chosen), [chosen]);
  const tick = (ids: readonly number[], on: boolean) =>
    onChange(on ? [...new Set([...selected, ...ids])] : selected.filter((id) => !ids.includes(id)));

  return (
    <OptionTree
      {...rest}
      tree={tree}
      count={paths.length}
      search={searchTree}
      holdsTick={(node) => stateOf(node) !== "none"}
      // One that is ticked in part shows which part.
      opensItself={useCallback((node: StoragePathNode) => stateOf(node) === "some", [stateOf])}
      row={(node) => ({
        icon: node.children.length > 0 ? "folder" : undefined,
        count: node.documentCount,
        checked: stateOf(node) === "all",
        indeterminate: stateOf(node) === "some",
        onChange: () => tick(node.ids, stateOf(node) !== "all"),
      })}
      direct={({ own, label, fullName }) => {
        const ids = own.map(({ id }) => id);
        return ids.length === 0
          ? null
          : {
              label: t("filters.directlyIn", { folder: label }),
              name: t("filters.directlyIn", { folder: fullName }),
              count: own.reduce((sum, item) => sum + item.document_count, 0),
              checked: checkState(ids, chosen) === "all",
              onChange: (on) => tick(ids, on),
            };
      }}
    />
  );
}
