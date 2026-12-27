import { useTranslation } from "react-i18next";
import type { UploadSummary } from "./uploadQueue";

/** "Uploading 2 files": the queue in one line. */
export function useSummaryText(): (summary: UploadSummary) => string {
  const { t } = useTranslation("upload");
  return ({ total, sending, processing, failed }) => {
    if (sending > 0) return t("panel.active", { count: sending });
    if (processing > 0) return t("panel.processing", { count: processing });
    if (failed > 0) return t("panel.failed", { count: failed });
    return t("panel.finished", { count: total });
  };
}
