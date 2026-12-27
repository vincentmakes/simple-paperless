import Button from "@mui/material/Button";
import { useTranslation } from "react-i18next";
import ResponsiveDialog from "@/components/ResponsiveDialog";
import ChooseStep from "./ChooseStep";
import { type Rejection, type UploadDetails } from "./uploadFiles";
import UploadList, { type UploadListProps } from "./UploadList";
import { summarize } from "./uploadQueue";
import { useSummaryText } from "./useSummaryText";

/** The files being chosen, before they are sent. */
export interface UploadDraft {
  files: File[];
  rejected: Rejection[];
  details: UploadDetails;
}

interface Props extends UploadListProps {
  open: boolean;
  step: "choose" | "progress";
  draft: UploadDraft;
  maxBytes: number;
  onAdd: (files: File[]) => void;
  onRemove: (file: File) => void;
  onDetails: (change: Partial<UploadDetails>) => void;
  onStart: () => void;
  onMore: () => void;
  onClose: () => void;
}

/** Choose files, then watch them go. Closing it does not stop anything. */
export default function UploadDialog({
  open,
  step,
  draft,
  maxBytes,
  onAdd,
  onRemove,
  onDetails,
  onStart,
  onMore,
  onClose,
  ...list
}: Props) {
  const { t } = useTranslation("upload");
  const summaryText = useSummaryText();
  const count = draft.files.length;
  const summary = summarize(list.items);
  const working = summary.sending + summary.processing > 0;

  if (step === "progress") {
    return (
      <ResponsiveDialog
        open={open}
        onClose={onClose}
        title={summaryText(summary)}
        actions={
          <>
            <Button onClick={onMore}>{t("actions.more")}</Button>
            <Button variant="contained" onClick={onClose}>
              {working ? t("actions.background") : t("actions.done")}
            </Button>
          </>
        }
      >
        <UploadList {...list} />
      </ResponsiveDialog>
    );
  }
  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title={t("title")}
      onSubmit={() => {
        if (count > 0) onStart();
      }}
      actions={
        count > 0 && (
          <>
            <Button onClick={onClose}>{t("common:actions.cancel")}</Button>
            <Button type="submit" variant="contained">
              {t("actions.upload", { count })}
            </Button>
          </>
        )
      }
    >
      <ChooseStep
        {...draft}
        maxBytes={maxBytes}
        onAdd={onAdd}
        onRemove={onRemove}
        onDetails={onDetails}
      />
    </ResponsiveDialog>
  );
}
