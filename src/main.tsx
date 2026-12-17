import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { currentWindowLabel } from "./api";
import "./App.css";

const root = document.getElementById("root");
if (!root) throw new Error("Élément #root introuvable");

const windowLabel = currentWindowLabel();
document.body.dataset.window = windowLabel;

// Pas de menu contextuel du navigateur (« Inspecter », « Recharger »…) en production.
if (import.meta.env.PROD) {
  document.addEventListener("contextmenu", (e) => {
    if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
  });
}

createRoot(root).render(
  <StrictMode>
    <App windowLabel={windowLabel} />
  </StrictMode>,
);
