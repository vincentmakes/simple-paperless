/** Gateway and native app refuse any unsafe request without this header (CSRF defence). */
export const CLIENT_HEADERS = { "X-Requested-With": "SimplePaperless" } as const;
