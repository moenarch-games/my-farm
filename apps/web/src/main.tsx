import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./app/farmPlatform";
import { installSessionEvidenceListeners } from "./features/diagnostics/sessionEvidence";
import "./styles.css";

installSessionEvidenceListeners();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
