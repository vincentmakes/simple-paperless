import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { fileTypeName } from "@/lib/fileType";

/** What to call a kind of file: "PDF document", or its MIME type when we have no words for it. */
export function useFileTypeText(): (mimeType: string | null) => string {
  const { t } = useTranslation("detail");
  return useCallback(
    (mimeType) => {
      const type = fileTypeName(mimeType);
      switch (type?.kind) {
        case "pdf":
          return t("fileTypes.pdf");
        case "text":
          return t("fileTypes.text");
        case "office":
          return t("fileTypes.office");
        case "email":
          return t("fileTypes.email");
        case "image":
          return t("fileTypes.image", { format: type.format });
        default:
          return mimeType || t("fileTypes.unknown");
      }
    },
    [t],
  );
}
