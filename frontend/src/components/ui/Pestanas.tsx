// Tarea 5 · spec frontend-app · pestañas con línea inferior animada (Biblioteca).
import { motion } from "framer-motion";
import { useId } from "react";
import estilos from "./ui.module.css";

interface PestanasProps<T extends string> {
  pestanas: { id: T; nombre: string }[];
  activa: T;
  onChange: (id: T) => void;
  etiquetaGrupo: string;
}

export function Pestanas<T extends string>({ pestanas, activa, onChange, etiquetaGrupo }: PestanasProps<T>) {
  const grupo = useId();
  return (
    <div className={estilos.pestanas} role="tablist" aria-label={etiquetaGrupo}>
      {pestanas.map((p) => {
        const esActiva = p.id === activa;
        return (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={esActiva}
            className={[estilos.pestana, esActiva ? estilos.pestanaActiva : ""].join(" ")}
            onClick={() => onChange(p.id)}
          >
            {p.nombre}
            {esActiva ? (
              <motion.span
                layoutId={`pestana-${grupo}`}
                className={estilos.pestanaLinea}
                transition={{ type: "spring", stiffness: 520, damping: 40 }}
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
