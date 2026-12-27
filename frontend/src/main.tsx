import "@fontsource-variable/inter";
import "@/i18n";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { listenForInstallPrompt } from "./pwa/install";

// The browser offers this once, early, and long before Settings is opened.
listenForInstallPrompt();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
