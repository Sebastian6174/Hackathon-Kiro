// Tarea 5 · spec frontend-app · interruptor 48×28 con perilla animada (estados "on" y "off" del diseño).
import { motion } from "framer-motion";
import estilos from "./ui.module.css";

interface InterruptorProps {
  activo: boolean;
  onChange: (activo: boolean) => void;
  /** Texto accesible; obligatorio porque el interruptor no lleva texto visible. */
  etiqueta: string;
  /** «sobrio» usa un tono apagado para no competir con el botón principal de la pantalla. */
  tono?: "acento" | "sobrio";
}

export function Interruptor({ activo, onChange, etiqueta, tono = "acento" }: InterruptorProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      aria-label={etiqueta}
      className={[
        estilos.interruptor,
        activo ? (tono === "sobrio" ? estilos.interruptorSobrioActivo : estilos.interruptorActivo) : "",
        activo ? estilos.alineadoDerecha : "",
      ].join(" ")}
      onClick={() => onChange(!activo)}
    >
      <motion.span
        layout
        className={estilos.perilla}
        transition={{ type: "spring", stiffness: 700, damping: 34 }}
        whileTap={{ scaleX: 1.25 }}
      />
    </button>
  );
}
