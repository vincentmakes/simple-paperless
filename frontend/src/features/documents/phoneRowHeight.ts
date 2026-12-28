import type { GroupedRow } from "@/components/grid/rowGrouping";
import { memberIndent } from "@/components/grid/treeIndent";
import { layout, typography } from "@/theme";
import type { DocumentRow } from "@/types";

/** The measures `PhoneRow` is drawn with; the height below adds them up. */
export const PHONE_ROW = {
  paddingX: 16,
  paddingY: 10,
  thumbWidth: 46,
  thumbHeight: 60,
  gap: 14,
  titleSize: 15,
  titleLine: 20,
  metaLine: 18,
  metaGap: 2,
  tagsHeight: 24,
  tagsGap: 6,
} as const;

let canvas: CanvasRenderingContext2D | null | undefined;

function textWidth(text: string): number {
  if (canvas === undefined) {
    // jsdom has no canvas; everything is one line there.
    canvas = navigator.userAgent.includes("jsdom")
      ? null
      : document.createElement("canvas").getContext("2d");
  }
  if (!canvas) return 0;
  canvas.font = `500 ${PHONE_ROW.titleSize}px ${typography.fontFamily}`;
  return canvas.measureText(text).width;
}

/** How far a document in a folder is moved in. */
export const phoneRowIndent = ({ __level }: GroupedRow<DocumentRow>) =>
  __level === undefined ? 0 : memberIndent(__level).phone;

/**
 * The grid positions rows before it draws them, so the height has to be known
 * from the data: a title may take a second line, a document may have no tags.
 */
export function phoneRowHeight(row: GroupedRow<DocumentRow>, gridWidth: number, measure = textWidth): number {
  const p = PHONE_ROW;
  const available = gridWidth - 2 * p.paddingX - phoneRowIndent(row) - p.thumbWidth - p.gap;
  // Wrapping at words wastes some room, so a title that barely fits gets two lines.
  const lines = gridWidth > 0 && measure(row.title) > available - 2 ? 2 : 1;
  const text =
    lines * p.titleLine +
    p.metaGap +
    p.metaLine +
    (row.tags.length ? p.tagsGap + p.tagsHeight : 0);
  return Math.max(layout.gridRowHeightPhone, Math.max(text, p.thumbHeight) + 2 * p.paddingY + 1);
}
