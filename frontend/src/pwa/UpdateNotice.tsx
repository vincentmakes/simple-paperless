import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { registerSW } from "virtual:pwa-register";
import { api } from "@/api/client";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { useNotify } from "@/hooks/useNotify";
import { usePrefs } from "@/hooks/usePrefs";
import type { Health } from "@/types";

/** Browsers look for a new version on page loads only, and an app stays open. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

/** The version that was running when Reload was last pressed; empty before the first time. */
const DEFAULTS = { reloadedFrom: "" };
const validate = ({ reloadedFrom }: Record<string, unknown>) =>
  typeof reloadedFrom === "string" ? { reloadedFrom } : {};

/**
 * Registers the service worker, and offers a reload once a new version is
 * ready. Never reloads by itself: someone may be in the middle of an edit.
 *
 * The browser announces a new version whenever `sw.js` has changed. A cache in
 * front that delivers changing copies of it would bring the message back after
 * every Reload. So once this version has been reloaded, the server has to run
 * another one before there is an offer again. The price: a rebuild that keeps
 * its version number is then not announced in this browser, and takes over
 * when all tabs are closed.
 */
export default function UpdateNotice() {
  const { t } = useTranslation();
  const notify = useNotify();
  const [{ reloadedFrom }, setPrefs] = usePrefs("update", DEFAULTS, validate);
  // The library may announce the same version twice: only the last question counts.
  const { run } = useLatestRequest();
  const announce = useRef<(reload: () => void) => void>(() => {});
  useEffect(() => {
    const offer = (reload: () => void) =>
      notify.info(t("update.available"), {
        action: {
          label: t("actions.reload"),
          onClick: () => {
            setPrefs({ reloadedFrom: __APP_VERSION__ });
            reload();
          },
        },
        persistent: true,
      });
    announce.current = (reload) => {
      if (reloadedFrom !== __APP_VERSION__) return offer(reload);
      void run(async ({ signal, isCurrent }) => {
        // Without an answer, one message too many is better than a release nobody hears of.
        const server = await api.get<Health>("/health", { signal }).catch(() => null);
        if (isCurrent() && server?.version !== __APP_VERSION__) offer(reload);
      });
    };
  });

  useEffect(() => {
    let registration: ServiceWorkerRegistration | undefined;
    let checked = Date.now();
    const activate = registerSW({
      onNeedRefresh: () => announce.current(() => void activate()),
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
