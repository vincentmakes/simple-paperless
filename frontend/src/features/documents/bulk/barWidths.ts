/**
 * What the floating bulk bar needs, in pixels. "Out of inbox" is not always among its actions, and
 * without it the bar is narrower.
 *
 * One pair of numbers serves all languages, so the longest one sets them. Measured in Chromium with a
 * selection of three digits, plus a few pixels:
 *  - with words: 753.5 (French), with "Out of inbox" 902.5 (Portuguese); English has 697 and 826
 *  - with icons: 428.5 and 472.5 (both Spanish, for "seleccionados"); English has 388 and 432
 * `besidePreview` has the margins of 16 px at both sides on top. A longer label, another action, or a
 * language with longer words needs them measured again.
 */
export interface BarWidths {
  /** Up to this width of the bar's own room its buttons have icons only. */
  iconsOnlyUpTo: number;
  /** The least free width of the grid for the bar to stay beside the preview. */
  besidePreview: number;
}

const USUAL: BarWidths = { iconsOnlyUpTo: 757, besidePreview: 461 };
const WITH_INBOX: BarWidths = { iconsOnlyUpTo: 907, besidePreview: 505 };

export const barWidths = (withInbox: boolean): BarWidths => (withInbox ? WITH_INBOX : USUAL);
