import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { onSignOnRequired } from "@/api/client";
import ConfirmDialog from "@/components/ConfirmDialog";
import { signOnPath } from "@/lib/returnPath";

/**
 * Says that the sign-on in front of the app has expired, and offers to renew
 * it. Never navigates by itself: someone may be in the middle of an edit, and
 * a proxy that is set up wrongly would send the browser round in circles.
 */
export default function SignOnNotice() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useEffect(() => onSignOnRequired(() => setOpen(true)), []);

  const signOnAgain = () => {
    const { pathname, search, hash } = window.location;
    // A real navigation, to an address the service worker leaves to the
    // network; the router would stay inside the app.
    window.location.assign(signOnPath(pathname + search + hash));
  };

  return (
    <ConfirmDialog
      open={open}
      title={t("signOn.title")}
      body={t("signOn.body")}
      confirmLabel={t("signOn.again")}
      cancelLabel={t("signOn.notNow")}
      focusButton={false}
      onConfirm={signOnAgain}
      onClose={() => setOpen(false)}
    />
  );
}
