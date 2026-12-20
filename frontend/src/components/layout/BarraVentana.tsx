// Barra de título propia para la ventana sin bordes de Tauri (minimizar, maximizar/restaurar, cerrar y arrastre).
import { useEffect, useState, type MouseEvent } from "react";
import {
  esAppEscritorio,
  ventanaAlternarMaximizar,
  ventanaCerrar,
  ventanaEstaMaximizada,
  ventanaIniciarArrastre,
  ventanaMinimizar,
} from "../../lib/escritorio";
import { Icon } from "../icons/Icon";
import estilos from "./layout.module.css";

export function BarraVentana() {
  const enEscritorio = esAppEscritorio();
  const [maximizada, setMaximizada] = useState(true);

  useEffect(() => {
    if (!enEscritorio) return;
    let vigente = true;
    const sincronizar = () => {
      void ventanaEstaMaximizada().then((v) => {
        if (vigente) setMaximizada(v);
      });
    };
    sincronizar();
    window.addEventListener("resize", sincronizar);
    return () => {
      vigente = false;
      window.removeEventListener("resize", sincronizar);
    };
  }, [enEscritorio]);

  if (!enEscritorio) return null;

  const iniciarArrastre = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    if (e.detail === 2) {
      void ventanaAlternarMaximizar().then(setMaximizada);
      return;
    }
    void ventanaIniciarArrastre();
  };

  return (
    <header className={estilos.barraVentana} onMouseDown={iniciarArrastre}>
      <div className={estilos.barraMarca}>
        <Icon nombre="marca" tamano={16} />
        <span className={estilos.barraTitulo}>Señas Vivas</span>
      </div>

      <div className={estilos.barraControles}>
        <button
          type="button"
          className={estilos.barraBoton}
          aria-label="Minimizar ventana"
          title="Minimizar"
          onClick={() => void ventanaMinimizar()}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <rect x="2" y="6" width="8" height="1.2" rx="0.6" fill="currentColor" />
          </svg>
        </button>

        <button
          type="button"
          className={estilos.barraBoton}
          aria-label={maximizada ? "Restaurar ventana" : "Maximizar ventana"}
          title={maximizada ? "Restaurar" : "Maximizar"}
          onClick={() => void ventanaAlternarMaximizar().then(setMaximizada)}
        >
          {maximizada ? (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="M3.5 4.5V2.5H9.5V8.5H7.5M2.5 4.5H7.5V9.5H2.5V4.5Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.15"
              />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <rect
                x="2.2"
                y="2.2"
                width="7.6"
                height="7.6"
                rx="1"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
              />
            </svg>
          )}
        </button>

        <button
          type="button"
          className={[estilos.barraBoton, estilos.barraCerrar].join(" ")}
          aria-label="Cerrar aplicación"
          title="Cerrar"
          onClick={() => void ventanaCerrar()}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M3 3L9 9M9 3L3 9"
              stroke="currentColor"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
    </header>
  );
}
