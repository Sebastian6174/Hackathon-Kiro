// Tarea 5 · spec frontend-app · barra fina que se llena con animación (similitud, confianza, progreso).
import { motion } from "framer-motion";
import estilos from "./ui.module.css";

interface BarraValorProps {
  /** Entre 0 y 1. */
  valor: number;
  alto?: number;
  color?: string;
  fondo?: string;
  ancho?: number | string;
  etiqueta?: string;
}

export function BarraValor({
  valor,
  alto = 2,
  color = "var(--color-accent)",
  fondo,
  ancho = "100%",
  etiqueta,
}: BarraValorProps) {
  const limitado = Math.min(1, Math.max(0, valor));
  return (
    <div
      className={estilos.barra}
      style={{ height: alto, width: ancho, background: fondo, borderRadius: alto / 2 }}
      role={etiqueta ? "progressbar" : undefined}
      aria-label={etiqueta}
      aria-valuemin={etiqueta ? 0 : undefined}
      aria-valuemax={etiqueta ? 100 : undefined}
      aria-valuenow={etiqueta ? Math.round(limitado * 100) : undefined}
    >
      <motion.div
        className={estilos.barraValor}
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: `${limitado * 100}%` }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  );
}
