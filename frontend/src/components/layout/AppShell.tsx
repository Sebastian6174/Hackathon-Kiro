// Tarea 5 · spec frontend-app · estructura de la app con barra de ventana propia, splash de arranque y avisos.
import { useCallback, useState } from "react";
import { useLocation, useOutlet } from "react-router-dom";
import { useAppState } from "../../state/AppState";
import { Icon } from "../icons/Icon";
import { BarraVentana } from "./BarraVentana";
import { EscuchaGlobal } from "./EscuchaGlobal";
import { MenuLateral } from "./MenuLateral";
import { PantallaCarga } from "./PantallaCarga";
import estilos from "./layout.module.css";

export function AppShell() {
  const ubicacion = useLocation();
  const pantalla = useOutlet();
  const { aviso } = useAppState();
  const [backendListo, setBackendListo] = useState(false);
  const marcarListo = useCallback(() => setBackendListo(true), []);
  // Cambiar el tipo de acción de "Nuevo atajo" cambia la URL, pero no debe reiniciar la pantalla.
  const claveTransicion = ubicacion.pathname.replace(/^\/atajos\/nuevo\/.*/, "/atajos/nuevo");

  return (
    <div className={estilos.marcoApp}>
      <BarraVentana />
      {!backendListo ? (
        <PantallaCarga alListo={marcarListo} />
      ) : (
        <div className={estilos.app}>
          <EscuchaGlobal />
          <MenuLateral />
          <main className={estilos.principal}>
            <div key={claveTransicion} className={estilos.vistaRuta}>
              {pantalla}
            </div>
          </main>

          <div className={estilos.avisos} aria-live="polite" role="status">
            {aviso ? (
              <div key={aviso.id} className={estilos.aviso}>
                <Icon nombre="check" tamano={16} />
                {aviso.texto}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
