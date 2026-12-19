// Tarea 7 · spec frontend-app · selector segmentado en píldora ("Palabra" / "Gesto de atajo").
import { motion } from "framer-motion";
import { useId } from "react";
import estilos from "./ui.module.css";

interface SegmentadoProps<T extends string> {
  opciones: { id: T; etiqueta: string }[];
  valor: T;
  onChange: (valor: T) => void;
  etiquetaGrupo: string;
}

export function Segmentado<T extends string>({ opciones, valor, onChange, etiquetaGrupo }: SegmentadoProps<T>) {
  const grupo = useId();
  return (
    <div className={estilos.segmentado} role="radiogroup" aria-label={etiquetaGrupo}>
      {opciones.map((opcion) => {
        const activo = opcion.id === valor;
        return (
          <button
            key={opcion.id}
            type="button"
            role="radio"
            aria-checked={activo}
            className={[estilos.segmento, activo ? estilos.segmentoActivo : ""].join(" ")}
            onClick={() => onChange(opcion.id)}
          >
            {activo ? (
              <motion.span
                layoutId={`segmento-${grupo}`}
                className={estilos.segmentoFondo}
                transition={{ type: "spring", stiffness: 500, damping: 36 }}
              />
            ) : null}
            <span className={estilos.segmentoTexto}>{opcion.etiqueta}</span>
          </button>
        );
      })}
    </div>
  );
}
