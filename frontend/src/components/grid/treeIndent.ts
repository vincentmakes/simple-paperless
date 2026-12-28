import { layout } from "@/theme/tokens";

const { phone, desktop, max } = layout.treeIndent;

const pixels = (steps: number) => ({ phone: steps * phone, desktop: steps * desktop });

/** How far something at this level of a tree is moved in, the top being 0, as an `sx` value. */
export function treeIndent(level: number) {
  const indent = pixels(Math.min(level, max));
  return { xs: `${indent.phone}px`, sm: `${indent.desktop}px` };
}

/**
 * The same, in pixels, for the rows of a group at this level: one step further in than its header,
 * also where the levels do not count any more.
 */
export const memberIndent = (level: number) => pixels(Math.min(level, max) + 1);

/**
 * For the element that is one row with `TreeLines`: they end at its border box. `overflow: hidden` would cut
 * them at the padding box, which leaves a gap where the border between two rows is.
 */
export const treeRow = { clipPath: "inset(0)" } as const;
