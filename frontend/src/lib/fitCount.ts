/**
 * How many leading items fit into `available` pixels, keeping room for the
 * "+N" item whenever some are left out. At least one item always shows; the
 * caller lets it shrink.
 */
export function fitCount(
  widths: readonly number[],
  available: number,
  gap: number,
  moreWidth: number,
): number {
  const total = widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, widths.length - 1);
  if (total <= available) return widths.length;
  let used = 0;
  let count = 0;
  for (const width of widths) {
    used += width + gap;
    if (used + moreWidth > available) break;
    count += 1;
  }
  return Math.max(1, count);
}
