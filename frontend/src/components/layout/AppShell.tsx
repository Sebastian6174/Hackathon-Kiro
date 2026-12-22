// Tarea 5 · spec frontend-app · estructura de la app con barra de ventana propia, splash de arranque y avisos.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useOutlet } from "react-router-dom";
import { useAppState } from "../../state/AppState";
import { Icon } from "../icons/Icon";
import { BarraVentana } from "./BarraVentana";
import { EscuchaGlobal } from "./EscuchaGlobal";
import { MenuLateral } from "./MenuLateral";
import { PantallaCarga } from "./PantallaCarga";
import estilos from "./layout.module.css";

const TITULOS_RUTA: Array<{ prefijo: string; titulo: string; anuncio: string }> = [
  { prefijo: "/inicio", titulo: "Inicio · Iris", anuncio: "Página de inicio: bienvenida y resumen de Iris" },
  { prefijo: "/registrar", titulo: "Registrar seña · Iris", anuncio: "Registrar seña: graba nuevas señas, gestos o comandos de voz" },
  { prefijo: "/biblioteca", titulo: "Biblioteca · Iris", anuncio: "Biblioteca: consulta, reproduce y administra tus señas, gestos y voces" },
  { prefijo: "/agente", titulo: "Loto · Iris", anuncio: "Loto: asistente de control por voz y pantalla" },
  { prefijo: "/atajos", titulo: "Atajos · Iris", anuncio: "Atajos con gestos y voz: automatiza tareas en tu computador" },
  { prefijo: "/flujos", titulo: "Flujos · Iris", anuncio: "Editor visual de flujos de automatización" },
  { prefijo: "/traducir", titulo: "Traducir · Iris", anuncio: "Traducir: traduce lengua de señas en tiempo real y para videollamadas" },
  { prefijo: "/ajustes", titulo: "Ajustes · Iris", anuncio: "Ajustes: preferencias generales, claves API, voz, cámara y conexiones MCP" },
];

export function AppShell() {
  const ubicacion = useLocation();
  const pantalla = useOutlet();
  const { aviso } = useAppState();
  const [backendListo, setBackendListo] = useState(false);
  const [anuncioRuta, setAnuncioRuta] = useState("");
  const marcarListo = useCallback(() => setBackendListo(true), []);
  const mainRef = useRef<HTMLElement | null>(null);

  // Actualiza título del documento y anuncia cambios de pantalla al Narrador de Windows (WCAG 2.1 AA).
  useEffect(() => {
    const info =
      TITULOS_RUTA.find((r) => ubicacion.pathname.startsWith(r.prefijo)) ??
      TITULOS_RUTA[0]!;
    document.title = info.titulo;
    setAnuncioRuta(info.anuncio);
  }, [ubicacion.pathname]);

  // Cambiar el tipo de acción de "Nuevo atajo" cambia la URL, pero no debe reiniciar la pantalla.
  const claveTransicion = ubicacion.pathname.replace(/^\/atajos\/nuevo\/.*/, "/atajos/nuevo");

  return (
    <div className={estilos.marcoApp}>
      <a
        href="#contenido-principal"
        className="saltar-contenido"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Saltar al contenido principal
      </a>
      <div className="solo-lectores" role="status" aria-live="polite" aria-atomic="true">
        {anuncioRuta}
      </div>
      <BarraVentana />
      {!backendListo ? (
        <PantallaCarga alListo={marcarListo} />
      ) : (
        <div className={estilos.app}>
          <EscuchaGlobal />
          <MenuLateral />
          <main
            id="contenido-principal"
            ref={mainRef}
            tabIndex={-1}
            className={estilos.principal}
            aria-label="Contenido principal"
          >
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
