// Tarea 3.1 · spec frontend-app · menú para elegir cuál cámara del dispositivo usar.
import { AnimatePresence, motion } from "framer-motion";
import { useRef, useState } from "react";
import { useCamara } from "../../camera/CamaraContext";
import { useCerrarAlExterior } from "../../hooks/useCerrarAlExterior";
import { Icon } from "../icons/Icon";
import estilos from "./camara.module.css";

export function SelectorCamara() {
  const { dispositivos, dispositivoId, info, elegir } = useCamara();
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  useCerrarAlExterior(contenedor, abierto, () => setAbierto(false));

  if (dispositivos.length === 0) return null;
  const actual = dispositivos.find((d) => d.id === dispositivoId);
  const nombre = actual?.etiqueta ?? info?.etiqueta ?? "Elegir cámara";

  return (
    <div className={estilos.selector} ref={contenedor}>
      <motion.button
        type="button"
        className={estilos.selectorBoton}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-label={`Cámara: ${nombre}. Cambiar de cámara`}
        onClick={() => setAbierto((v) => !v)}
        whileTap={{ scale: 0.96 }}
      >
        <Icon nombre="camara" tamano={16} />
        <span className={estilos.selectorTexto}>{nombre}</span>
        <Icon nombre="chevronAbajo" tamano={14} />
      </motion.button>
      <AnimatePresence>
        {abierto ? (
          <motion.ul
            role="listbox"
            aria-label="Cámaras disponibles"
            className={estilos.selectorLista}
            initial={{ opacity: 0, scale: 0.94, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: -6 }}
            transition={{ duration: 0.16 }}
          >
            <li className={["rotulo", estilos.selectorTitulo].join(" ")} aria-hidden="true">
              Cámaras disponibles
            </li>
            {dispositivos.map((d) => {
              const activa = d.id === dispositivoId;
              return (
                <li key={d.id} role="option" aria-selected={activa}>
                  <button
                    type="button"
                    className={[estilos.selectorOpcion, activa ? estilos.selectorActiva : ""].join(" ")}
                    onClick={() => {
                      setAbierto(false);
                      if (!activa) elegir(d.id);
                    }}
                  >
                    <span>{d.etiqueta}</span>
                    {activa ? <Icon nombre="check" tamano={16} /> : null}
                  </button>
                </li>
              );
            })}
          </motion.ul>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
