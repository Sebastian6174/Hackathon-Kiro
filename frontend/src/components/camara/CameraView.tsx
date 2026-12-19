// Tarea 3.2 · spec frontend-app · panel de cámara de Traducir y Registrar seña.
// Usa la cámara real del dispositivo; si está apagada o sin permiso muestra el esqueleto de ejemplo del diseño.
import { motion } from "framer-motion";
import { useEffect, useRef, type ReactNode } from "react";
import { useCamara } from "../../camera/CamaraContext";
import { Boton } from "../ui/Boton";
import { EsqueletoSvg } from "./EsqueletoSvg";
import { SelectorCamara } from "./SelectorCamara";
import estilos from "./camara.module.css";

interface CameraViewProps {
  variante: "traducir" | "registrar";
  /** Texto después de "En vivo ·", por ejemplo "grabando". */
  rotuloExtra?: string;
  /** Contenido centrado sobre el video (por ejemplo, la cuenta de muestras). */
  children?: ReactNode;
}

export function CameraView({ variante, rotuloExtra, children }: CameraViewProps) {
  const { estado, stream, mensaje, usar, reintentar } = useCamara();
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => usar(), [usar]);

  useEffect(() => {
    const elemento = video.current;
    if (!elemento) return;
    elemento.srcObject = stream;
    if (stream) void elemento.play().catch(() => undefined);
  }, [stream, estado]);

  const activa = estado === "activa" && stream !== null;
  const hayProblema = estado === "negada" || estado === "sin-camara" || estado === "error";

  return (
    <div className={estilos.camara}>
      {activa ? <video ref={video} className={estilos.video} muted playsInline autoPlay aria-label="Vista de tu cámara" /> : null}
      {activa ? <div className={estilos.velo} /> : <EsqueletoSvg variante={variante} />}

      <p className={estilos.etiqueta}>
        {activa ? <span className={estilos.punto} aria-hidden="true" /> : null}
        {activa ? `En vivo${rotuloExtra ? ` · ${rotuloExtra}` : ""}` : "Cámara apagada"}
      </p>

      <SelectorCamara />

      {estado === "solicitando" ? (
        <motion.div className={estilos.mensaje} initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="status">
          Abriendo la cámara… Si el navegador te lo pide, pulsa «Permitir».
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
