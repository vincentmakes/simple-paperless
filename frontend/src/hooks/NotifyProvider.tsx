import Alert, { type AlertColor } from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Snackbar from "@mui/material/Snackbar";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, isAbortError } from "@/api/client";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { layout } from "@/theme";
import { NotifyContext, type Notify, type NotifyOptions } from "./useNotify";

interface Message extends NotifyOptions {
  id: number;
  severity: AlertColor;
  text: string;
}

const HIDE_AFTER_MS = 4000;
const HIDE_LONG_AFTER_MS = 8000;

let nextId = 0;

export default function NotifyProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [queue, setQueue] = useState<Message[]>([]);
  const [closing, setClosing] = useState(false);
  const message: Message | undefined = queue[0];

  const notify = useMemo<Notify>(() => {
    const push = (severity: AlertColor, text: string, options?: NotifyOptions) =>
      setQueue((q) => {
        // Ten failures of one kind are one message.
        if (q.some((m) => m.severity === severity && m.text === text)) return q;
        return [...q, { ...options, id: ++nextId, severity, text }];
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
    };
  }, [t]);

  const close = () => setClosing(true);

  return (
    <NotifyContext.Provider value={notify}>
      {children}
      <Snackbar
        key={message?.id ?? "idle"}
        open={message !== undefined && !closing}
        autoHideDuration={
          message?.severity === "error" || message?.action ? HIDE_LONG_AFTER_MS : HIDE_AFTER_MS
        }
        onClose={(_, reason) => {
          if (reason !== "clickaway") close();
        }}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        slotProps={{
          transition: {
            onExited: () => {
              setClosing(false);
              setQueue((q) => q.slice(1));
            },
          },
        }}
        sx={(theme) => ({
          [theme.breakpoints.down("sm")]: {
            bottom: `calc(${layout.bottomNavHeight + 8}px + env(safe-area-inset-bottom))`,
          },
        })}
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
              )
            }
          >
            {message.text}
          </Alert>
        )}
      </Snackbar>
    </NotifyContext.Provider>
  );
}
