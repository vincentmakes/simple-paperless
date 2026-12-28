import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import PageBody from "@/components/PageBody";
import PageHeader from "@/components/PageHeader";
import { useBootstrap } from "@/hooks/useAuth";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useSignOut } from "@/hooks/useSignOut";
import { useThemeMode, type ThemePreference } from "@/hooks/useThemeMode";
import { setLanguage, SUPPORTED_LANGUAGES } from "@/i18n";
import { install, useInstallState } from "@/pwa/install";
import { iconSize, layout } from "@/theme";

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <Card component="section" aria-labelledby={id} sx={{ p: { xs: 2, sm: 3 } }}>
      <Typography id={id} variant="h6" component="h2">
        {title}
      </Typography>
      {hint && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
          {hint}
        </Typography>
      )}
      <Box sx={{ mt: 2 }}>{children}</Box>
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "space-between",
        columnGap: 2,
        py: 1.25,
        borderTop: 1,
        borderColor: "divider",
        "&:first-of-type": { borderTop: 0, pt: 0 },
        "&:last-of-type": { pb: 0 },
      }}
    >
      <Typography component="dt" variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        component="dd"
        variant="body2"
        sx={{ m: 0, fontWeight: 500, minWidth: 0, overflowWrap: "anywhere" }}
      >
        {children}
      </Typography>
    </Box>
  );
}

/** Absent where the app is installed already or the browser cannot do it. */
function InstallSection() {
  const { t } = useTranslation("settings");
  const state = useInstallState();
  if (state === "none") return null;
  const steps: { icon: IconName; text: string }[] = [
    { icon: "ios_share", text: t("install.iosShare") },
    { icon: "add_box", text: t("install.iosAdd") },
  ];
  return (
    <Section title={t("install.title")} hint={t("install.hint")}>
      {state === "offered" ? (
        <Button
          variant="outlined"
          onClick={() => void install()}
          startIcon={<MaterialSymbol icon="install_desktop" size={iconSize.sm} />}
        >
          {t("install.action")}
        </Button>
      ) : (
        <Stack component="ol" spacing={1} sx={{ m: 0, p: 0, listStyle: "none" }}>
          {steps.map(({ icon, text }) => (
            <Box key={icon} component="li" sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
              <MaterialSymbol icon={icon} size={iconSize.md} color="primary.main" />
              <Typography variant="body2">{text}</Typography>
            </Box>
          ))}
        </Stack>
      )}
    </Section>
  );
}

export default function SettingsPage() {
  const { t, i18n } = useTranslation("settings");
  const { user, paperless } = useBootstrap();
  const { preference, setPreference } = useThemeMode();
  const signOut = useSignOut();
  usePageTitle(t("title"));

  const appearances: { value: ThemePreference; icon: IconName; label: string }[] = [
    { value: "light", icon: "light_mode", label: t("appearance.light") },
    { value: "dark", icon: "dark_mode", label: t("appearance.dark") },
    { value: "system", icon: "devices", label: t("appearance.system") },
  ];

  return (
    <PageBody maxWidth={layout.contentMaxWidth}>
      <PageHeader title={t("title")} />
      <Stack spacing={2}>
        <Section title={t("appearance.title")} hint={t("appearance.hint")}>
          <ToggleButtonGroup
            exclusive
            fullWidth
            value={preference}
            onChange={(_, next: ThemePreference | null) => next && setPreference(next)}
            aria-label={t("appearance.title")}
            sx={{ maxWidth: 420 }}
          >
            {appearances.map(({ value, icon, label }) => (
              <ToggleButton key={value} value={value} sx={{ gap: 1, py: 1 }}>
                <MaterialSymbol icon={icon} size={iconSize.md} />
                {label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Section>

        <Section title={t("language.title")}>
          <TextField
            select
            fullWidth
            label={t("language.label")}
            value={i18n.resolvedLanguage ?? "en"}
            onChange={(event) => void setLanguage(event.target.value)}
            sx={{ maxWidth: 420 }}
          >
            {SUPPORTED_LANGUAGES.map(({ code, label }) => (
              <MenuItem key={code} value={code}>
                {label}
              </MenuItem>
            ))}
          </TextField>
        </Section>

        <InstallSection />

        <Section title={t("about.title")}>
          <Box component="dl" sx={{ m: 0 }}>
            <Fact label={t("about.user")}>
              {user.display_name && user.display_name !== user.username
                ? `${user.display_name} (${user.username})`
                : user.username}
            </Fact>
            <Fact label={t("about.server")}>
              <Link href={paperless.url} target="_blank" rel="noopener noreferrer">
                {paperless.host}
              </Link>
            </Fact>
            <Fact label={t("about.serverVersion")}>
              {paperless.version ?? t("about.unknown")}
            </Fact>
            <Fact label={t("about.version")}>{__APP_VERSION__}</Fact>
          </Box>
          {/* Written by the production build; see `licenceTexts` in vite.config.ts. */}
          <Link
            href="/licences.txt"
            target="_blank"
            rel="noopener noreferrer"
            variant="body2"
            sx={{
              display: "inline-flex",
              alignItems: "center",
              minHeight: { xs: layout.touchTarget, sm: 0 },
              mt: { xs: 0.5, sm: 2 },
            }}
          >
            {t("about.licences")}
          </Link>
        </Section>

        <Section title={t("session.title")} hint={t("session.hint")}>
          <Button
            variant="outlined"
            color="error"
            onClick={() => void signOut()}
            startIcon={<MaterialSymbol icon="logout" size={iconSize.sm} />}
          >
            {t("common:userMenu.signOut")}
          </Button>
        </Section>
      </Stack>
    </PageBody>
  );
}
