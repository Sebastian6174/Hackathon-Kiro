// Tarea 5 · spec frontend-app · casilla de verificación de 20 px usada en el panel de Seguridad.
import { AnimatePresence, motion } from "framer-motion";
import { Icon } from "../icons/Icon";
import estilos from "./ui.module.css";

interface CasillaProps {
  marcada: boolean;
  onChange: (marcada: boolean) => void;
  etiqueta: string;
}

export function Casilla({ marcada, onChange, etiqueta }: CasillaProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={marcada}
      aria-label={etiqueta}
      className={[estilos.casilla, marcada ? estilos.casillaActiva : ""].join(" ")}
      onClick={() => onChange(!marcada)}
    >
      <AnimatePresence initial={false}>
        {marcada ? (
          <motion.span
            key="marca"
            initial={{ scale: 0, rotate: -30 }}
            animate={{ scale: 1, rotate: 0 }}
            exit={{ scale: 0 }}
            transition={{ type: "spring", stiffness: 600, damping: 28 }}
            style={{ display: "flex" }}
          >
            <Icon nombre="check" tamano={14} />
          </motion.span>
        ) : null}
      </AnimatePresence>
    </button>
  );
}
