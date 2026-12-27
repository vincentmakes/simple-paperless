import { useIsPhone } from "./useViewport";

/**
 * Whether a dialog covers the whole screen. Fields inside it then also take
 * `autoFocus={!fullScreen}`: focusing one would open the keyboard at once.
 */
export function useFullScreenDialog(): boolean {
  return useIsPhone();
}
