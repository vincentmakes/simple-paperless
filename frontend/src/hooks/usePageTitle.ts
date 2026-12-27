import { useEffect } from "react";
import { useTranslation } from "react-i18next";

/**
 * Set the browser tab's title. Pass `null` to leave it to someone else, e.g.
 * the list while a document is open on top of it.
 */
export function usePageTitle(title: string | null): void {
  const { t } = useTranslation();
  const appName = t("appName");
  useEffect(() => {
    if (title === null) return;
    const full = title ? `${title} · ${appName}` : appName;
    document.title = full;
    return () => {
      if (document.title === full) document.title = appName;
    };
  }, [title, appName]);
}
