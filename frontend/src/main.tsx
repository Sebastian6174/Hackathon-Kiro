// Tarea 5 · spec frontend-app · punto de entrada.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { PulsoHud } from "./pages/PulsoHud";
import "./styles/global.css";

const raiz = document.getElementById("root");
if (!raiz) throw new Error("No se encontró el elemento #root");

const esHudLoto = new URLSearchParams(window.location.search).get("hud") === "loto";

createRoot(raiz).render(
  <StrictMode>
    {esHudLoto ? <PulsoHud /> : <App />}
  </StrictMode>,
);
