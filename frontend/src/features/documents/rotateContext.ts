import { createContext, useContext } from "react";
import type { FileRotation, QuarterTurn } from "@/components/filePreview/PreviewToolbar";
import { useAuth, useBootstrap } from "@/hooks/useAuth";
import type { DocumentDetail, DocumentRow } from "@/types";

export interface Rotate {
  /** Does nothing for a document that is being turned already. */
  rotate: (document: DocumentRow, degrees: QuarterTurn) => void;
  /** The documents that are being turned. */
  pending: ReadonlySet<number>;
  /** The documents that were turned here, as they were read afterwards. */
  turned: ReadonlyMap<number, DocumentDetail>;
}

/**
 * One for the list, its preview and the document over it: a turn that was started in the preview is
 * still running when the document is opened. Without a provider nothing can be turned.
 */
export const RotateContext = createContext<Rotate | null>(null);

/**
 * What the toolbar over the file of this document needs to turn it, or `undefined` where Paperless-ngx
 * would not do so. It turns PDFs alone and says nothing about the others. Unlike other
 * changes, it lets only the owner do it, or anyone if there is none. Without a version there is no
 * way to tell when the turned file is there.
 */
export function useRotation(document: DocumentRow): FileRotation | undefined {
  const rotate = useContext(RotateContext);
  const { can } = useAuth();
  const { user } = useBootstrap();
  const { owner } = document;
  const offered =
    document.mime_type === "application/pdf" &&
    document.file_version !== null &&
    document.user_can_change &&
    can("change_document") &&
    (user.is_superuser || owner === null || owner === user.id);
  if (!rotate || !offered) return undefined;
  return {
    busy: rotate.pending.has(document.id),
    onRotate: (degrees) => rotate.rotate(document, degrees),
  };
}
