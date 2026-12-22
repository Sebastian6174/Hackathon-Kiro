// Píldora flotante superior de Loto con animación de onda para escucha y procesamiento.
import { useEffect, useState } from "react";
import type { FasePulso } from "../state/PulsoContext";
import estilos from "./PulsoHud.module.css";

interface PropsPildora {
  fase: FasePulso;
  detalle: string;
  textoUsuario?: string;
  flotanteWeb?: boolean;
  ventanaCompleta?: boolean;
  onClick?: () => void;
}

export function PulsoPildora({
  fase,
  detalle,
  textoUsuario = "",
  flotanteWeb = false,
  ventanaCompleta = false,
  onClick,
}: PropsPildora) {
  const esProcesando = fase === "procesando";
  const esConfirmar = fase === "confirmar";
  const texto =
    detalle.trim() ||
    (esProcesando ? "Pensando…" : esConfirmar ? "Confirmar acción" : "Escuchando voz…");
  const dichoRaw = textoUsuario.trim();
  const dicho =
    dichoRaw.length > 56 ? `… ${dichoRaw.slice(-54).trimStart()}` : dichoRaw;

  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        estilos.pildora,
        flotanteWeb ? estilos.flotanteWeb : "",
        ventanaCompleta ? estilos.ventanaCompleta : "",
        esProcesando ? estilos.procesando : "",
        esConfirmar ? estilos.confirmar : "",
      ].join(" ")}
      title="Loto activo"
    >
      <span className={estilos.onda} aria-hidden="true">
        <span className={estilos.barra} />
        <span className={estilos.barra} />
        <span className={estilos.barra} />
        <span className={estilos.barra} />
        <span className={estilos.barra} />
      </span>
      <span className={estilos.textos}>
        <span className={estilos.filaTop}>
          <span className={estilos.etiqueta}>Loto</span>
          <span className={estilos.separador} aria-hidden="true">
            ·
          </span>
          <span className={estilos.detalle}>{texto}</span>
        </span>
        {dicho ? <span className={estilos.dicho}>«{dicho}»</span> : null}
      </span>
    </button>
  );
}

/** Ventana flotante dedicada (`index.html?hud=loto`) siempre visible en la parte superior del PC. */
export function PulsoHud() {
  const [estado, setEstado] = useState<FasePulso>(() => {
    const g = (window as unknown as { __LOTO_HUD__?: { estado?: FasePulso } }).__LOTO_HUD__;
    if (g?.estado) return g.estado;
    const param = new URLSearchParams(window.location.search).get("estado");
    if (param === "procesando" || param === "confirmar" || param === "escuchando") return param;
    return "escuchando";
  });
  const [detalle, setDetalle] = useState<string>(() => {
    const g = (window as unknown as { __LOTO_HUD__?: { detalle?: string } }).__LOTO_HUD__;
    if (typeof g?.detalle === "string" && g.detalle.trim()) return g.detalle;
    const param = new URLSearchParams(window.location.search).get("estado");
    if (param === "procesando") return "Pensando…";
    if (param === "confirmar") return "Confirmar acción";
    return "Escuchando…";
  });

  useEffect(() => {
    document.documentElement.style.background = "#0e1012";
    document.body.style.background = "#0e1012";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";

    const alEvento = (ev: Event) => {
      const custom = ev as CustomEvent<{ estado?: FasePulso; detalle?: string }>;
      if (custom.detail?.estado) setEstado(custom.detail.estado);
      if (typeof custom.detail?.detalle === "string") setDetalle(custom.detail.detalle);
    };
    window.addEventListener("pulso-hud-estado", alEvento);
    return () => window.removeEventListener("pulso-hud-estado", alEvento);
  }, []);

  return (
    <div className={estilos.contenedorVentana}>
      <PulsoPildora fase={estado} detalle={detalle} ventanaCompleta />
    </div>
  );
}
