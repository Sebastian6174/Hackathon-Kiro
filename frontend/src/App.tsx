// Tarea 5 · spec frontend-app · rutas de la app. Usa HashRouter para que funcione también abierto como archivo o dentro de una app de escritorio.
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { CamaraProvider } from "./camera/CamaraContext";
import { AppShell } from "./components/layout/AppShell";
import { AppStateProvider } from "./state/AppState";
import { Ajustes } from "./pages/Ajustes";
import { Atajos } from "./pages/Atajos";
import { Biblioteca } from "./pages/Biblioteca";
import { EditorFlujo } from "./pages/EditorFlujo";
import { EditorVisualFlujo } from "./pages/EditorVisualFlujo";
import { HistorialAtajos } from "./pages/HistorialAtajos";
import { NuevoAtajo } from "./pages/NuevoAtajo";
import { RegistrarSena } from "./pages/RegistrarSena";
import { Traducir } from "./pages/Traducir";

export default function App() {
  return (
    <CamaraProvider>
      <AppStateProvider>
        <HashRouter>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<Navigate to="/traducir" replace />} />
              <Route path="traducir" element={<Traducir />} />
              <Route path="registrar" element={<RegistrarSena />} />
              <Route path="biblioteca" element={<Biblioteca />} />
              <Route path="atajos" element={<Atajos />} />
              <Route path="atajos/historial" element={<HistorialAtajos />} />
              <Route path="atajos/nuevo/:tipo" element={<NuevoAtajo />} />
              <Route path="atajos/:id/flujo" element={<EditorFlujo />} />
              <Route path="flujos" element={<EditorVisualFlujo />} />
              <Route path="ajustes" element={<Ajustes />} />
              <Route path="*" element={<Navigate to="/traducir" replace />} />
            </Route>
          </Routes>
        </HashRouter>
      </AppStateProvider>
    </CamaraProvider>
  );
}
