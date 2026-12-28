import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { treeIndent } from "@/components/grid/treeIndent";
import MaterialSymbol from "@/components/MaterialSymbol";
import { flattenTree, fold, type TreeNode } from "@/lib/tree";
import { iconSize, layout } from "@/theme";
import { SHORT, type OptionListProps } from "./OptionList";
import OptionRow, { type OptionRowProps } from "./OptionRow";
import OptionSearch from "./OptionSearch";

export interface OptionTreeProps<N extends TreeNode<N>> extends Pick<OptionListProps, "searchLabel" | "notSet"> {
  tree: readonly N[];
  /** How many entries there are at all levels: with many, there is a search box. */
  count: number;
  /** What a search leaves of the tree. Must be stable. */
  search: (tree: readonly N[], query: string) => readonly N[];
  /** Whether it is ticked itself, or something below it is. */
  holdsTick: (node: N) => boolean;
  /** Whether something in it is ticked that is not seen while it is closed. Must be stable. */
  opensItself: (node: N) => boolean;
  row: (node: N) => Pick<OptionRowProps, "checked" | "indeterminate" | "onChange" | "count" | "color" | "icon">;
  /** A first row inside a node, for what is directly in it. */
  direct?: (node: N) => Pick<OptionRowProps, "label" | "name" | "checked" | "onChange" | "count"> | null;
}

/** Width of the arrow, and of the room for it where there is none. */
const ARROW_WIDTH = { xs: layout.touchTarget, sm: 24 } as const;
/** So that a row begins where those begin that have an arrow. */
const NO_ARROW = { ml: { xs: 4, sm: 2 }, px: 0.75 } as const;

/** What the user opened or closed; what is not in here is closed. */
type Open = Readonly<Record<string, boolean>>;

/** A tree of checkboxes with document counts. What a tick on one of them means is up to the caller. */
export default function OptionTree<N extends TreeNode<N>>({
  tree,
  count,
  search,
  searchLabel,
  holdsTick,
  opensItself,
  row,
  direct,
  notSet,
}: OptionTreeProps<N>) {
  const { t } = useTranslation("documents");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<Open>({});
  const [openInSearch, setOpenInSearch] = useState<Open>({});

  // It stays open when that is not so any more: rows must not vanish under the pointer.
  useEffect(() => {
    const opening = flattenTree(tree).filter(opensItself);
    setOpen((current) => {
      const news = opening.filter(({ key }) => current[key] === undefined);
      return news.length === 0
        ? current
        : { ...current, ...Object.fromEntries(news.map(({ key }) => [key, true])) };
    });
  }, [tree, opensItself]);

  const wanted = fold(query.trim());
  const found = useMemo(() => (wanted ? search(tree, wanted) : tree), [search, tree, wanted]);
  const long = tree.length > SHORT + 1;
  const shown = long && !all && !wanted ? found.filter((node, i) => i < SHORT || holdsTick(node)) : found;

  const isOpen = (node: N) =>
    wanted
      ? // A match itself stays closed; what is above one is opened.
        (openInSearch[node.key] ?? !fold(node.label).includes(wanted))
      : (open[node.key] ?? false);
  const setNodeOpen = (key: string, value: boolean) =>
    (wanted ? setOpenInSearch : setOpen)((current) => ({ ...current, [key]: value }));

  const renderNode = (node: N, level: number) => {
    const hasChildren = node.children.length > 0;
    const expanded = hasChildren && isOpen(node);
    const own = expanded && direct?.(node);
    return (
      <Box component="li" key={node.key}>
        <Box sx={{ display: "flex", alignItems: "center", pl: treeIndent(level) }}>
          <Box sx={{ width: ARROW_WIDTH, flexShrink: 0, ml: { xs: -1.5, sm: -1 } }}>
            {hasChildren && (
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
            {...row(node)}
            sx={{ flex: 1, minWidth: 0, mx: 0, mr: -1, px: 0.75 }}
          />
        </Box>
        {expanded && (
          <List>
            {own && (
              <Box component="li" sx={{ pl: treeIndent(level + 1) }}>
                <OptionRow {...own} muted sx={{ mr: -1, ...NO_ARROW }} />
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
      {count > SHORT + 1 && (
        <OptionSearch
          label={searchLabel}
          value={query}
          onChange={(value) => {
            setQuery(value);
            setOpenInSearch({});
          }}
        />
      )}
      {notSet && !wanted && <OptionRow {...notSet} muted sx={NO_ARROW} />}
      <List>{shown.map((node) => renderNode(node, 0))}</List>
      {found.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
          {t("filters.noMatches")}
        </Typography>
      )}
      {long && !wanted && (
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
