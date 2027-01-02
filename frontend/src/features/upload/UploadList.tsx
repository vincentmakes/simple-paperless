import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { iconSize } from "@/theme";
import FileRow from "./FileRow";
import type { UploadItem, UploadState } from "./uploadQueue";

export interface UploadListProps {
  items: readonly UploadItem[];
  onOpen: (documentId: number) => void;
  onRetry: (id: number) => void;
  onCancel: (id: number) => void;
}

const LOOK: Record<UploadState["status"], { icon: IconName; color: string }> = {
  queued: { icon: "schedule", color: "text.secondary" },
  uploading: { icon: "upload", color: "primary.main" },
  processing: { icon: "pending", color: "primary.main" },
  done: { icon: "check_circle", color: "success.main" },
  failed: { icon: "error", color: "error.main" },
  delayed: { icon: "hourglass_empty", color: "warning.main" },
};

/** Paperless-ngx starts its messages with the file name, which is right above already. */
const withoutName = (message: string, name: string) =>
  message.startsWith(`${name}: `) ? message.slice(name.length + 2) : message;

function describe(state: UploadState, name: string, t: TFunction<"upload">): string {
  switch (state.status) {
    case "queued":
      return t("state.queued");
    case "uploading":
      if (state.progress === null) return t("state.uploadingUnknown");
      return t("state.uploading", { percent: Math.round(state.progress * 100) });
    case "processing":
      return t("state.processing");
    case "done":
      return t("state.done");
    case "delayed":
      return t("state.delayed");
    case "failed":
      if (state.message) return withoutName(state.message, name);
      return state.error ? apiErrorMessage(state.error, t as TFunction) : t("failure.unknown");
  }
}

/** In percent, or `undefined` for a bar without an end. */
const barValue = (state: UploadState) =>
  state.status === "uploading" && state.progress !== null ? state.progress * 100 : undefined;

/** Every file of the queue with its state and what can be done about it. */
export default function UploadList({ items, onOpen, onRetry, onCancel }: UploadListProps) {
  const { t } = useTranslation("upload");
  return (
    <Box component="ul" aria-label={t("panel.label")} sx={{ m: 0, p: 0, listStyle: "none" }}>
      {items.map(({ id, file: { name }, state }) => (
        <FileRow
          key={id}
          icon={LOOK[state.status].icon}
          iconColor={LOOK[state.status].color}
          name={name}
          detail={describe(state, name, t)}
          detailColor={state.status === "failed" ? "error.main" : undefined}
          action={
            state.status === "done" && state.documentId !== null ? (
              <Button
                size="small"
                aria-label={t("actions.openFile", { name })}
                onClick={() => onOpen(state.documentId as number)}
              >
                {t("actions.open")}
              </Button>
            ) : state.status === "failed" ? (
              <Button
                size="small"
                aria-label={t("actions.retryFile", { name })}
                onClick={() => onRetry(id)}
              >
                {t("actions.retry")}
              </Button>
            ) : state.status === "queued" || state.status === "uploading" ? (
              <IconButton
                size="small"
                aria-label={t("actions.cancel", { name })}
                onClick={() => onCancel(id)}
              >
                <MaterialSymbol icon="close" size={iconSize.sm} />
              </IconButton>
            ) : undefined
          }
        >
          {(state.status === "uploading" || state.status === "processing") && (
            <LinearProgress
              aria-label={name}
              variant={barValue(state) === undefined ? "indeterminate" : "determinate"}
              value={barValue(state)}
              sx={{ mt: 0.75, height: 4, borderRadius: 2 }}
            />
          )}
        </FileRow>
      ))}
    </Box>
  );
}
