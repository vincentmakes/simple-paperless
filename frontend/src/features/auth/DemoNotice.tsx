import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useTranslation } from "react-i18next";

/** The accounts of the simulated server (`USERS` in backend/fake_paperless/store.py) besides `demo`. */
const READER = { username: "reader", password: "reader" };
const MFA = { username: "mfa", password: "mfa", code: "123456" };

/** What a visitor of the demo has to know to sign in. Only in the demo's build. */
export default function DemoNotice() {
  const { t } = useTranslation("auth");
  return (
    // Not an alert: it is there from the start and interrupts nobody.
    <Alert severity="info" role="note">
      {t("demo.intro")}
      <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>
        <li>{t("demo.reader", READER)}</li>
        <li>{t("demo.mfa", MFA)}</li>
      </Box>
    </Alert>
  );
}
