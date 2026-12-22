// Tarea 3.2 · spec frontend-app · panel de cámara de Traducir y Registrar seña.
// Usa la cámara real del dispositivo; si está apagada o sin permiso muestra el esqueleto de ejemplo del diseño.
import { motion } from "framer-motion";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import type { Cuadro } from "../../api/types";
import { useCamara } from "../../camera/CamaraContext";
import { construirCssFilter } from "../../camera/filtrosCamara";
import { useAppState } from "../../state/AppState";
import { Boton } from "../ui/Boton";
import { EsqueletoSvg } from "./EsqueletoSvg";
import { PuntosOverlay } from "./PuntosOverlay";
import { SelectorCamara } from "./SelectorCamara";
import estilos from "./camara.module.css";

interface CameraViewProps {
  variante: "traducir" | "registrar";
  /** Texto después de "En vivo ·", por ejemplo "grabando". */
  rotuloExtra?: string;
  /** Contenido centrado sobre el video (por ejemplo, la cuenta de muestras). */
  children?: ReactNode;
  /** Referencia mutable al último cuadro de puntos clave (para animar el canvas a 60+ fps sin re-renders). */
  cuadroRef?: RefObject<Cuadro | null>;
  /** Último cuadro de puntos clave controlado (respaldo si no se pasa cuadroRef). */
  cuadro?: Cuadro | null;
  /** Número de manos visibles para el rótulo en vivo. */
  manosDetectadas?: 0 | 1 | 2;
  /** Video que lee `useSignCapture`; sin esto el panel usa uno propio. */
  videoRef?: RefObject<HTMLVideoElement | null>;
  /** El modelo de manos todavía está cargando. */
  cargandoModelo?: boolean;
}

/** «1 mano» o «2 manos»; vacío si no hay manos o no hay detección. */
function rotuloManos(manosDetectadas: 0 | 1 | 2 | undefined, cuadro: Cuadro | null | undefined): string {
  const n = manosDetectadas ?? (cuadro ? (cuadro.mano_izquierda ? 1 : 0) + (cuadro.mano_derecha ? 1 : 0) : 0);
  if (n === 0) return "";
  return `${n} ${n === 1 ? "mano" : "manos"}`;
}

export function CameraView({ variante, rotuloExtra, children, cuadroRef, cuadro, manosDetectadas, videoRef, cargandoModelo }: CameraViewProps) {
  const { estado, stream, mensaje, usar, reintentar } = useCamara();
  const { filtrosCamara } = useAppState();
  const filtroVideo = construirCssFilter(filtrosCamara);
  const propio = useRef<HTMLVideoElement>(null);
  const video = videoRef ?? propio;

  useEffect(() => usar(), [usar]);

  useEffect(() => {
    const elemento = video.current;
    if (!elemento) return;
    elemento.srcObject = stream;
    if (stream) void elemento.play().catch(() => undefined);
  }, [stream, estado, video]);

  const activa = estado === "activa" && stream !== null;
  const hayProblema = estado === "negada" || estado === "sin-camara" || estado === "error";

  return (
    <div className={estilos.camara}>
      {activa ? (
        <video
          ref={video}
          className={estilos.video}
          style={filtroVideo !== "none" ? { filter: filtroVideo } : undefined}
          muted
          playsInline
          autoPlay
          aria-label="Vista de tu cámara"
        />
      ) : null}
      {activa ? <div className={estilos.velo} /> : <EsqueletoSvg variante={variante} />}
      {activa && (cuadroRef || cuadro) ? <PuntosOverlay cuadroRef={cuadroRef} cuadro={cuadro} videoRef={video} /> : null}

      <p className={estilos.etiqueta}>
        {activa ? <span className={estilos.punto} aria-hidden="true" /> : null}
        {activa ? ["En vivo", rotuloExtra, rotuloManos(manosDetectadas, cuadro)].filter(Boolean).join(" · ") : "Cámara apagada"}
      </p>

      <SelectorCamara />

      {estado === "solicitando" ? (
        <motion.div className={estilos.mensaje} initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="status">
          Abriendo la cámara… Si el navegador te lo pide, pulsa «Permitir».
        </motion.div>
      ) : null}

      {activa && cargandoModelo ? (
        <motion.div className={estilos.mensaje} initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="status">
          Cargando el modelo de manos…
        </motion.div>
      ) : null}
      {hayProblema ? (
        <motion.div className={estilos.mensaje} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} role="alert">
          <span>{mensaje}</span>
          <Boton variante="acento" compacto onClick={reintentar} icono="regrabar">
            Reintentar
          </Boton>
        </motion.div>
      ) : null}

      {children ? <div className={estilos.contenido}>{children}</div> : null}
    </div>
  );
}

