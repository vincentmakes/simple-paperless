import Alert, { type AlertColor } from "@mui/material/Alert";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Snackbar from "@mui/material/Snackbar";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ApiError, isAbortError } from "@/api/client";
import MaterialSymbol from "@/components/MaterialSymbol";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { iconSize, layout } from "@/theme";
import { aboveBar } from "./messagesAbove";
import { NotifyContext, NotifyHostContext, type Notify, type NotifyOptions } from "./useNotify";

interface Message extends NotifyOptions {
  id: number;
  severity: AlertColor;
  text: string;
}

const HIDE_AFTER_MS = 4000;
const HIDE_LONG_AFTER_MS = 8000;

let nextId = 0;

/** The same list when there is nothing to take out. */
const withoutKey = (queue: Message[], key: string | undefined) =>
  key !== undefined && queue.some((m) => m.key === key) ? queue.filter((m) => m.key !== key) : queue;

function hideAfter({ severity, action, persistent }: Message): number | null {
  if (persistent) return null;
  return severity === "error" || action ? HIDE_LONG_AFTER_MS : HIDE_AFTER_MS;
}

export default function NotifyProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [queue, setQueue] = useState<Message[]>([]);
  // The message that is fading out. It keeps its place until it is gone.
  const [closing, setClosing] = useState<number | null>(null);
  const message: Message | undefined =
    queue.find((m) => m.id === closing) ?? queue.find((m) => !m.persistent) ?? queue[0];

  // A message appears in the dialog that is open at that moment, else on the
  // page, and stays there: only a dialog that closes hands it on.
  const [hosts, setHosts] = useState<readonly HTMLElement[]>([]);
  const [place, setPlace] = useState<{ id?: number; host: HTMLElement | null }>({ host: null });
  if (place.id !== message?.id || (place.host && !hosts.includes(place.host))) {
    setPlace({ id: message?.id, host: hosts.at(-1) ?? null });
  }
  const registerHost = useCallback((host: HTMLElement) => {
    setHosts((all) => [...all, host]);
    return () => setHosts((all) => all.filter((h) => h !== host));
  }, []);

  const notify = useMemo<Notify>(() => {
    const push = (severity: AlertColor, text: string, options?: NotifyOptions) =>
      setQueue((q) => {
        const others = withoutKey(q, options?.key);
        // Ten failures of one kind are one message.
        if (others.some((m) => m.severity === severity && m.text === text)) return others;
        return [...others, { ...options, id: ++nextId, severity, text }];
      });
    return {
      success: (text, options) => push("success", text, options),
      error: (text, options) => push("error", text, options),
      info: (text, options) => push("info", text, options),
      apiError: (err) => {
        if (isAbortError(err)) return;
        if (err instanceof ApiError && err.code === "not_authenticated") return;
        push("error", apiErrorMessage(err, t));
      },
      dismiss: (key) => setQueue((q) => withoutKey(q, key)),
      clear: () => setQueue((q) => q.filter((m) => m.persistent)),
    };
  }, [t]);

  const close = () => setClosing(message?.id ?? null);

  const snackbar = (
    <Snackbar
      key={message?.id ?? "idle"}
      open={message !== undefined && message.id !== closing}
      autoHideDuration={message ? hideAfter(message) : null}
      onClose={(_, reason) => {
        if (reason !== "clickaway") close();
      }}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      slotProps={{
        transition: {
          onExited: () => {
            setClosing(null);
            setQueue((q) => q.filter((m) => m !== message));
          },
        },
      }}
      sx={(theme) => {
        const phone = `calc(${layout.bottomNavHeight + 8}px + env(safe-area-inset-bottom))`;
        // A dialog covers the bar at the lower edge, so there a message keeps its usual place.
        const bottom = place.host ? (usual: string) => usual : aboveBar;
        return {
          [theme.breakpoints.down("sm")]: { bottom: bottom(phone) },
          [theme.breakpoints.up("sm")]: { bottom: bottom(theme.spacing(3)) },
        };
      }}
    >
      {message && (
        <Alert
          severity={message.severity}
          variant="filled"
          onClose={close}
          closeText={t("actions.close")}
          sx={{ width: "100%", boxShadow: 6, alignItems: "center" }}
          action={
            message.action && (
              <>
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => {
                    message.action?.onClick();
                    close();
                  }}
                >
                  {message.action.label}
                </Button>
                {message.persistent && (
                  <IconButton
                    color="inherit"
                    size="small"
                    aria-label={t("actions.close")}
                    onClick={close}
                  >
                    <MaterialSymbol icon="close" size={iconSize.sm} />
                  </IconButton>
                )}
              </>
            )
          }
        >
          {message.text}
        </Alert>
      )}
    </Snackbar>
  );

  return (
    <NotifyContext.Provider value={notify}>
      <NotifyHostContext.Provider value={registerHost}>{children}</NotifyHostContext.Provider>
      {createPortal(snackbar, place.host ?? document.body)}
    </NotifyContext.Provider>
  );
}
