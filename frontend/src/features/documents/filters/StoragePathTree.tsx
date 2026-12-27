import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { checkState } from "@/components/grid/selection";
import MaterialSymbol from "@/components/MaterialSymbol";
import { buildStoragePathTree, flattenTree, type StoragePathNode } from "@/lib/storagePathTree";
import { iconSize, layout } from "@/theme";
import type { StoragePath } from "@/types";
import { SHORT, type OptionListProps } from "./OptionList";
import OptionRow from "./OptionRow";
import OptionSearch from "./OptionSearch";

export interface StoragePathTreeProps extends Pick<OptionListProps, "selected" | "onChange" | "notSet"> {
  paths: readonly StoragePath[];
}

/** Width of the arrow, and of the room for it where there is none. */
const ARROW_WIDTH = { xs: layout.touchTarget, sm: 24 } as const;

/** Folder states: what the user opened or closed; what is not in here is closed. */
type Open = Readonly<Record<string, boolean>>;

const foldCase = (text: string) => text.toLocaleLowerCase();

/** The part of the tree that matches: a match with all it holds, and the way to it. */
function search(nodes: readonly StoragePathNode[], wanted: string): StoragePathNode[] {
  return nodes.flatMap((node) => {
    // With a slash it is a longer piece of the name that is wanted.
    const text = wanted.includes("/") ? node.fullName : node.label;
    if (foldCase(text).includes(wanted)) return [node];
    const children = search(node.children, wanted);
    return children.length > 0 ? [{ ...node, own: [], children }] : [];
  });
}

/**
 * The storage paths as folders with checkboxes. A folder stands for everything
 * below it, so a folder is never a filter of its own: what is selected are ids.
 */
export default function StoragePathTree({ paths, selected, onChange, notSet }: StoragePathTreeProps) {
  const { t, i18n } = useTranslation("documents");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<Open>({});
  const [openInSearch, setOpenInSearch] = useState<Open>({});

  const tree = useMemo(
    () => buildStoragePathTree(paths, i18n.resolvedLanguage),
    [paths, i18n.resolvedLanguage],
  );
  const chosen = useMemo(() => new Set(selected), [selected]);

  // A folder that is ticked in part shows which part. It stays open when the
  // rest is ticked too: rows must not vanish under the pointer.
  useEffect(() => {
    const partial = flattenTree(tree).filter(({ ids }) => checkState(ids, chosen) === "some");
    setOpen((current) => {
      const news = partial.filter(({ key }) => current[key] === undefined);
      return news.length === 0
        ? current
        : { ...current, ...Object.fromEntries(news.map(({ key }) => [key, true])) };
    });
  }, [tree, chosen]);

  const wanted = foldCase(query.trim());
  const found = useMemo(() => (wanted ? search(tree, wanted) : tree), [tree, wanted]);
  const cut = tree.length > SHORT + 1 && !all && !wanted;
  const shown = cut
    ? found.filter(({ ids }, i) => i < SHORT || checkState(ids, chosen) !== "none")
    : found;

  const isOpen = (node: StoragePathNode) =>
    wanted
      ? // A match itself stays closed; what is above one is opened.
        (openInSearch[node.key] ?? !foldCase(node.label).includes(wanted))
      : (open[node.key] ?? false);
  const setNodeOpen = (key: string, value: boolean) =>
    (wanted ? setOpenInSearch : setOpen)((current) => ({ ...current, [key]: value }));
  const tick = (ids: readonly number[], on: boolean) =>
    onChange(on ? [...new Set([...selected, ...ids])] : selected.filter((id) => !ids.includes(id)));

  const indent = (level: number) => {
    const steps = Math.min(level, layout.treeIndent.max);
    return { xs: `${steps * layout.treeIndent.phone}px`, sm: `${steps * layout.treeIndent.desktop}px` };
  };

  const renderNode = (node: StoragePathNode, level: number) => {
    const isFolder = node.children.length > 0;
    const state = checkState(node.ids, chosen);
    const expanded = isFolder && isOpen(node);
    const ownIds = node.own.map(({ id }) => id);
    return (
      <Box component="li" key={node.key}>
        <Box sx={{ display: "flex", alignItems: "center", pl: indent(level) }}>
          <Box sx={{ width: ARROW_WIDTH, flexShrink: 0, ml: { xs: -1.5, sm: -1 } }}>
            {isFolder && (
              <IconButton
                aria-expanded={expanded}
                aria-label={
                  expanded
                    ? t("grid.collapseGroup", { group: node.fullName })
                    : t("grid.expandGroup", { group: node.fullName })
                }
                onClick={() => setNodeOpen(node.key, !expanded)}
                sx={{
                  p: 0,
                  width: ARROW_WIDTH,
                  height: ARROW_WIDTH,
                  minWidth: 0,
                  color: "text.secondary",
                }}
              >
                <MaterialSymbol
                  icon="keyboard_arrow_down"
                  size={iconSize.sm}
                  sx={{ transform: expanded ? "none" : "rotate(-90deg)", transition: "transform 150ms" }}
                />
              </IconButton>
            )}
          </Box>
          <OptionRow
            label={node.label}
            name={node.fullName}
            icon={isFolder ? "folder" : undefined}
            count={node.documentCount}
            checked={state === "all"}
            indeterminate={state === "some"}
            onChange={() => tick(node.ids, state !== "all")}
            sx={{ flex: 1, minWidth: 0, mx: 0, mr: -1, px: 0.75 }}
          />
        </Box>
        {expanded && (
          <List>
            {ownIds.length > 0 && (
              <Box component="li" sx={{ pl: indent(level + 1) }}>
                <OptionRow
                  label={t("filters.directlyIn", { folder: node.label })}
                  name={t("filters.directlyIn", { folder: node.fullName })}
                  count={node.own.reduce((sum, item) => sum + item.document_count, 0)}
                  checked={checkState(ownIds, chosen) === "all"}
                  onChange={(on) => tick(ownIds, on)}
                  muted
                  sx={{ mr: -1, ml: { xs: 4, sm: 2 }, px: 0.75 }}
                />
              </Box>
            )}
            {node.children.map((child) => renderNode(child, level + 1))}
          </List>
        )}
      </Box>
    );
  };

  return (
    <>
      {paths.length > SHORT + 1 && (
        <OptionSearch
          label={t("filters.searchStoragePaths")}
          value={query}
          onChange={(value) => {
            setQuery(value);
            setOpenInSearch({});
          }}
        />
      )}
      {notSet && !wanted && (
        <OptionRow
          label={notSet.label}
          checked={notSet.checked}
          onChange={notSet.onChange}
          muted
          sx={{ ml: { xs: 4, sm: 2 }, px: 0.75 }}
        />
      )}
      <List>{shown.map((node) => renderNode(node, 0))}</List>
      {found.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
          {t("filters.noMatches")}
        </Typography>
      )}
      {tree.length > SHORT + 1 && !wanted && (
        <Button size="small" onClick={() => setAll(!all)} sx={{ mt: 0.5, ml: -0.5 }}>
          {all ? t("filters.showFewer") : t("filters.showAll", { count: tree.length })}
        </Button>
      )}
    </>
  );
}

function List({ children }: { children: ReactNode }) {
  return (
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
      {children}
    </Box>
  );
}
