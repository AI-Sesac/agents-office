import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { inTauri, memoryBackend, tauriBackend } from "./backend";
import "./styles.css";

const backend = inTauri() ? await tauriBackend() : memoryBackend();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App backend={backend} />
  </React.StrictMode>,
);
