import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useDocumentNavigation } from "@/features/documents/useDocumentNavigation";
import { useAuth } from "@/hooks/useAuth";
import { appEvents } from "@/lib/appEvents";
import DropOverlay from "./DropOverlay";
import { UploadContext, type UploadValue } from "./uploadContext";
import UploadDialog, { type UploadDraft } from "./UploadDialog";
import { addFiles, megabytes, NO_DETAILS } from "./uploadFiles";
import { UploadQueue } from "./uploadQueue";
import UploadsPanel from "./UploadsPanel";
import { useFileDrag } from "./useFileDrag";

// eslint-disable-next-line react-refresh/only-export-components
export { useUpload } from "./uploadContext";

const NOTHING_CHOSEN: UploadDraft = { files: [], rejected: [], details: NO_DETAILS };
const NOT_ALLOWED: UploadValue = { openUpload: () => {} };

export function UploadProvider({ children }: { children: ReactNode }) {
  const { can, bootstrap } = useAuth();
  if (!can("add_document") || !bootstrap) {
    return <UploadContext.Provider value={NOT_ALLOWED}>{children}</UploadContext.Provider>;
  }
  return (
    <ActiveUploadProvider maxBytes={megabytes(bootstrap.limits.max_upload_mb)}>
      {children}
    </ActiveUploadProvider>
  );
}

const announce = (documentId: number | null) =>
  appEvents.emit("documentsChanged", documentId === null ? {} : { ids: [documentId] });

function ActiveUploadProvider({ maxBytes, children }: { maxBytes: number; children: ReactNode }) {
  const [queue] = useState(() => new UploadQueue({ onDone: announce }));
  const items = useSyncExternalStore(queue.subscribe, queue.getItems);
  // The step stays as it is while the dialog fades out.
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"choose" | "progress">("choose");
  const [draft, setDraft] = useState<UploadDraft>(NOTHING_CHOSEN);
  const { openDocument } = useDocumentNavigation();

  useEffect(() => () => queue.stop(), [queue]);

  const add = useCallback(
    (files: File[]) =>
      setDraft((current) => ({ ...current, ...addFiles(current.files, files, maxBytes) })),
    [maxBytes],
  );
  const choose = useCallback(
    (files: File[]) => {
      // Files dropped onto the open dialog join the ones chosen before.
      if (!(open && step === "choose")) setDraft(NOTHING_CHOSEN);
      setStep("choose");
      setOpen(true);
      add(files);
    },
    [open, step, add],
  );
  // The context value is stable, so opening the dialog does not redraw the app.
  const latestChoose = useRef(choose);
  useEffect(() => {
    latestChoose.current = choose;
  });
  const [value] = useState<UploadValue>(() => ({
    openUpload: (files = []) => latestChoose.current(files),
  }));

  const start = () => {
    queue.clear("done");
    queue.add(draft.files, draft.details);
    setStep("progress");
  };

  const hovering = useFileDrag(choose);

  // Closing the tab would lose what has not been sent yet.
  const sending = items.some((i) => i.state.status === "queued" || i.state.status === "uploading");
  useEffect(() => {
    if (!sending) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [sending]);

  const list = {
    items,
    onOpen: (documentId: number) => {
      setOpen(false);
      openDocument(documentId);
    },
    onRetry: (id: number) => queue.retry(id),
    onCancel: (id: number) => queue.cancel(id),
  };
  const watching = open && step === "progress";

  return (
    <UploadContext.Provider value={value}>
      {children}
      <UploadDialog
        {...list}
        // Cancelling the last file leaves nothing to watch.
        open={open && !(watching && items.length === 0)}
        step={step}
        draft={draft}
        maxBytes={maxBytes}
        onAdd={add}
        onRemove={(file) =>
          setDraft((current) => ({ ...current, files: current.files.filter((f) => f !== file) }))
        }
        onDetails={(change) =>
          setDraft((current) => ({ ...current, details: { ...current.details, ...change } }))
        }
        onStart={start}
        onMore={() => choose([])}
        onClose={() => setOpen(false)}
      />
      {items.length > 0 && !watching && (
        <UploadsPanel {...list} onDismiss={() => queue.clear("done", "failed", "delayed")} />
      )}
      <DropOverlay open={hovering} />
    </UploadContext.Provider>
  );
}
