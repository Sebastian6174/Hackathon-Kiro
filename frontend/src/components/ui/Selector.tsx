// Tarea 7 · spec frontend-app · lista desplegable con la apariencia de campo con línea (Categoría, Si ya está abierta).
import { AnimatePresence, motion } from "framer-motion";
import { useId, useRef, useState } from "react";
import { useCerrarAlExterior } from "../../hooks/useCerrarAlExterior";
import { Icon } from "../icons/Icon";
import estilos from "./ui.module.css";

interface SelectorProps {
  etiqueta: string;
  opciones: readonly string[];
  valor: string;
  onChange: (valor: string) => void;
  caja?: boolean;
}

export function Selector({ etiqueta, opciones, valor, onChange, caja }: SelectorProps) {
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  const idLista = useId();
  useCerrarAlExterior(contenedor, abierto, () => setAbierto(false));

  return (
    <div className={estilos.campo}>
      <span className={estilos.etiqueta}>{etiqueta}</span>
      <div className={estilos.selector} ref={contenedor}>
        <button
          type="button"
          className={[estilos.campoEntrada, estilos.selectorBoton, caja ? estilos.campoCaja : ""].join(" ")}
          aria-haspopup="listbox"
          aria-expanded={abierto}
          aria-controls={idLista}
          aria-label={`${etiqueta}: ${valor}`}
          onClick={() => setAbierto((v) => !v)}
        >
          <span>{valor}</span>
          <Icon
            nombre="chevronAbajo"
            tamano={18}
            className={[estilos.selectorChevron, abierto ? estilos.selectorChevronAbierto : ""].join(" ")}
          />
        </button>
        <AnimatePresence>
          {abierto ? (
            <motion.ul
              id={idLista}
              role="listbox"
              className={estilos.lista}
              style={{ listStyle: "none", margin: 0 }}
              initial={{ opacity: 0, y: -6, scaleY: 0.92 }}
              animate={{ opacity: 1, y: 0, scaleY: 1 }}
              exit={{ opacity: 0, y: -6, scaleY: 0.92 }}
              transition={{ duration: 0.16 }}
            >
              {opciones.map((opcion) => (
                <li key={opcion} role="option" aria-selected={opcion === valor}>
                  <button
                    type="button"
                    className={[estilos.opcion, opcion === valor ? estilos.opcionActiva : ""].join(" ")}
                    onClick={() => {
                      onChange(opcion);
                      setAbierto(false);
                    }}
                  >
                    {opcion}
                    {opcion === valor ? <Icon nombre="check" tamano={16} /> : null}
                  </button>
                </li>
              ))}
            </motion.ul>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}

