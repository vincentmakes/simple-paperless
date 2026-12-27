import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { registerSW } from "virtual:pwa-register";
import { useNotify } from "@/hooks/useNotify";

/** Browsers look for a new version on page loads only, and an app stays open. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * Registers the service worker, and offers a reload once a new version is
 * ready. Never reloads by itself: someone may be in the middle of an edit.
 */
export default function UpdateNotice() {
  const { t } = useTranslation();
  const notify = useNotify();
  const offer = useRef<(reload: () => void) => void>(() => {});
  useEffect(() => {
    offer.current = (reload) =>
      notify.info(t("update.available"), {
        action: { label: t("actions.reload"), onClick: reload },
        persistent: true,
      });
  });

  useEffect(() => {
    let registration: ServiceWorkerRegistration | undefined;
    let checked = Date.now();
    const activate = registerSW({
      onNeedRefresh: () => offer.current(() => void activate()),
      onRegisteredSW: (_url, registered) => {
        registration = registered;
      },
    });
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - checked < CHECK_EVERY_MS) return;
      checked = Date.now();
      // Offline is no news here; the next visit tries again.
      registration?.update().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  return null;
}
