import type { ReactNode } from "react";
import { UploadContext, type UploadValue } from "./uploadContext";

// eslint-disable-next-line react-refresh/only-export-components
export { useUpload } from "./uploadContext";

const NOT_BUILT_YET: UploadValue = { openUpload: () => {} };

export function UploadProvider({ children }: { children: ReactNode }) {
  return <UploadContext.Provider value={NOT_BUILT_YET}>{children}</UploadContext.Provider>;
}
