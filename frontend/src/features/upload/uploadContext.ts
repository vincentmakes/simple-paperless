import { createContext, useContext } from "react";

export interface UploadValue {
  /** Open the upload dialog, with these files already in it if given. */
  openUpload: (files?: File[]) => void;
}

export const UploadContext = createContext<UploadValue | null>(null);

export function useUpload(): UploadValue {
  const value = useContext(UploadContext);
  if (!value) throw new Error("useUpload needs an UploadProvider");
  return value;
}
