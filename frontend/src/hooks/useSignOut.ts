import { useCallback } from "react";
import { useAuth } from "./useAuth";
import { useNotify } from "./useNotify";

/** Sign out, and say so when it did not work. */
export function useSignOut(): () => Promise<void> {
  const { logout } = useAuth();
  const notify = useNotify();
  return useCallback(async () => {
    try {
      await logout();
    } catch (err) {
      notify.apiError(err);
    }
  }, [logout, notify]);
}
