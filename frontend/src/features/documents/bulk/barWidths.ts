/**
 * What the floating bulk bar needs, in pixels. "Out of inbox" is not always among its actions, and
 * without it the bar is narrower. Counted with a selection of three digits.
 */
export interface BarWidths {
  /** Up to this width of the bar's own room its buttons have icons only. */
  iconsOnlyUpTo: number;
  /** The least free width of the grid for the bar to stay beside the preview. */
  besidePreview: number;
}

const USUAL: BarWidths = { iconsOnlyUpTo: 700, besidePreview: 340 };
const WITH_INBOX: BarWidths = { iconsOnlyUpTo: 830, besidePreview: 464 };

export const barWidths = (withInbox: boolean): BarWidths => (withInbox ? WITH_INBOX : USUAL);
