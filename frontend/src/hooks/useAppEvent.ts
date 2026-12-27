import { useEffect, useRef } from "react";
import { appEvents, type AppEvents } from "@/lib/appEvents";

/** Run `handler` on every `event` while mounted. The handler need not be stable. */
export function useAppEvent<K extends keyof AppEvents>(
  event: K,
  handler: (payload: AppEvents[K]) => void,
): void {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => appEvents.on(event, (payload) => latest.current(payload)), [event]);
}
