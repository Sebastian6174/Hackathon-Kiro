// Tarea 5 · spec frontend-app · rutas de la app. Usa HashRouter para que funcione también abierto como archivo o dentro de una app de escritorio.
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { CamaraProvider } from "./camera/CamaraContext";
import { AppShell } from "./components/layout/AppShell";
import { AppStateProvider } from "./state/AppState";
import { PulsoProvider, usePulso } from "./state/PulsoContext";
import { esAppEscritorio } from "./lib/escritorio";
import { Agente } from "./pages/Agente";
import { Ajustes } from "./pages/Ajustes";
import { Atajos } from "./pages/Atajos";
import { Biblioteca } from "./pages/Biblioteca";
import { EditorFlujo } from "./pages/EditorFlujo";
import { EditorVisualFlujo } from "./pages/EditorVisualFlujo";
import { HistorialAtajos } from "./pages/HistorialAtajos";
import { Inicio } from "./pages/Inicio";
import { NuevoAtajo } from "./pages/NuevoAtajo";
import { PulsoHud, PulsoPildora } from "./pages/PulsoHud";
import { RegistrarSena } from "./pages/RegistrarSena";
import { Traducir } from "./pages/Traducir";

function PildoraPulsoWeb() {
  const { config, actualizarConfig, activo, ejecutando, fase, detalleFase, textoUsuario, desactivarPulso } = usePulso();
  if (esAppEscritorio() || (!activo && !ejecutando) || !config.mostrarBarraFlotante) return null;
  return (
    <PulsoPildora
      fase={fase}
      detalle={detalleFase}
      textoUsuario={textoUsuario}
      flotanteWeb
      minimizada={config.barraFlotanteMinimizada}
      onClick={desactivarPulso}
      onMinimizar={() => actualizarConfig({ barraFlotanteMinimizada: true })}
      onExpandir={() => actualizarConfig({ barraFlotanteMinimizada: false })}
      onOcultar={() => actualizarConfig({ mostrarBarraFlotante: false })}
    />
  );
}

export default function App() {
  return (
    <CamaraProvider>
      <AppStateProvider>
        <PulsoProvider>
          <PildoraPulsoWeb />
          <HashRouter>
            <Routes>
              <Route path="pulso-hud" element={<PulsoHud />} />
              <Route element={<AppShell />}>
                <Route index element={<Inicio />} />
                <Route path="inicio" element={<Inicio />} />
                <Route path="traducir" element={<Traducir />} />
                <Route path="registrar" element={<RegistrarSena />} />
                <Route path="biblioteca" element={<Biblioteca />} />
                <Route path="atajos" element={<Atajos />} />
                <Route path="atajos/historial" element={<HistorialAtajos />} />
                <Route path="atajos/nuevo/:tipo" element={<NuevoAtajo />} />
                <Route path="atajos/:id/flujo" element={<EditorFlujo />} />
                <Route path="flujos" element={<EditorVisualFlujo />} />
                <Route path="agente" element={<Agente />} />
                <Route path="ajustes" element={<Ajustes />} />
                <Route path="*" element={<Navigate to="/inicio" replace />} />
              </Route>
            </Routes>
          </HashRouter>
        </PulsoProvider>
      </AppStateProvider>
    </CamaraProvider>
  );
}
