import { useSyncExternalStore } from "react";
import {
  getNativeCapabilities,
  subscribeToNativeCapabilities,
  type NativeCapabilities,
} from "@/lib/nativeShell";

/** What the native app around the client can do. In a browser, and until the app has said so, nothing. */
export function useNativeCapabilities(): NativeCapabilities {
  return useSyncExternalStore(subscribeToNativeCapabilities, getNativeCapabilities);
}
