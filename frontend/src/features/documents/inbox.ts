import { isInInbox } from "@/lib/tagTree";
import type { DocumentRow } from "@/types";

/** The column with "Remove from inbox", which is there while the list is filtered on the inbox. */
export const INBOX_COLUMN = "inbox_action";

/**
 * Whether "Remove from inbox" is offered for a row, given the inbox tags: only for a document that
 * is in the inbox and that the user may change.
 */
export const canLeaveInbox = (row: DocumentRow, inboxTagIds: readonly number[]): boolean =>
  row.user_can_change && isInInbox(row.tags, inboxTagIds);
