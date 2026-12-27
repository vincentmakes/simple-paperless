import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import ErrorState from "@/components/ErrorState";
import { UnreadableFileError } from "./unreadableFile";

interface Props {
  error: unknown;
  onRetry: () => void;
  /** The way to the file that is left: downloading it. */
  download: ReactNode;
}

export default function PreviewError({ error, onRetry, download }: Props) {
  const { t } = useTranslation("detail");
  const message = !(error instanceof UnreadableFileError)
    ? undefined
    : error.reason === "password"
      ? t("preview.password")
      : t("preview.damaged");
  return (
    <ErrorState
      title={t("preview.errorTitle")}
      error={error}
      message={message}
      onRetry={onRetry}
      action={download}
    />
  );
}
