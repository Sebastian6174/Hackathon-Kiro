// Componente select personalizado de Iris: alto contraste, apertura inteligente (arriba/abajo) y navegación por teclado.
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useId, useRef, useState } from "react";
import { useCerrarAlExterior } from "../../hooks/useCerrarAlExterior";
import { Icon } from "../icons/Icon";
import estilos from "./SelectIris.module.css";

export interface OpcionSelectIris {
  valor: string;
  etiqueta: string;
  detalle?: string;
}

interface SelectIrisProps {
  opciones: readonly OpcionSelectIris[];
  valor: string;
  onChange: (valor: string) => void;
  ariaLabel?: string;
  id?: string;
  compacto?: boolean;
  deshabilitado?: boolean;
  direccion?: "auto" | "arriba" | "abajo";
  className?: string;
}

export function SelectIris({
  opciones,
  valor,
  onChange,
  ariaLabel,
  id,
  compacto = false,
  deshabilitado = false,
  direccion = "auto",
  className,
}: SelectIrisProps) {
  const [abierto, setAbierto] = useState(false);
  const [haciaArriba, setHaciaArriba] = useState(direccion === "arriba");
  const [indiceActivo, setIndiceActivo] = useState(-1);
  const contenedorRef = useRef<HTMLDivElement>(null);
  const idLista = useId();

  useCerrarAlExterior(contenedorRef, abierto, () => setAbierto(false));

  const opcionActual = opciones.find((o) => o.valor === valor) ?? opciones[0];

  const alternar = () => {
    if (deshabilitado) return;
    if (!abierto) {
      if (direccion === "arriba") {
        setHaciaArriba(true);
      } else if (direccion === "abajo") {
        setHaciaArriba(false);
      } else if (contenedorRef.current) {
        const rect = contenedorRef.current.getBoundingClientRect();
        const espacioAbajo = window.innerHeight - rect.bottom;
        const espacioArriba = rect.top;
        setHaciaArriba(espacioAbajo < 310 && espacioArriba > espacioAbajo);
      }
      const idx = opciones.findIndex((o) => o.valor === valor);
      setIndiceActivo(idx >= 0 ? idx : 0);
    }
    setAbierto((v) => !v);
  };

  useEffect(() => {
    if (!abierto) return;
    const alTecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setAbierto(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setIndiceActivo((i) => (opciones.length === 0 ? -1 : (i + 1) % opciones.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setIndiceActivo((i) => (opciones.length === 0 ? -1 : (i - 1 + opciones.length) % opciones.length));
      } else if (e.key === "Enter" && indiceActivo >= 0 && opciones[indiceActivo]) {
        e.preventDefault();
        onChange(opciones[indiceActivo]!.valor);
        setAbierto(false);
      }
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [abierto, indiceActivo, onChange, opciones]);

  return (
    <div
      ref={contenedorRef}
      className={[estilos.raiz, abierto ? estilos.raizAbierta : "", className ?? ""].join(" ")}
    >
      <button
        id={id}
        type="button"
        disabled={deshabilitado}
        className={[
          estilos.disparador,
          compacto ? estilos.disparadorCompacto : "",
          abierto ? estilos.disparadorAbierto : "",
        ].join(" ")}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-controls={idLista}
        aria-activedescendant={abierto && indiceActivo >= 0 ? `${idLista}-op-${indiceActivo}` : undefined}
        aria-label={ariaLabel ? `${ariaLabel}: ${opcionActual?.etiqueta ?? ""}` : undefined}
        onClick={alternar}
      >
        <span className={estilos.valorTexto}>{opcionActual?.etiqueta ?? ""}</span>
        <Icon
          nombre="chevronAbajo"
          tamano={compacto ? 14 : 16}
          className={[estilos.chevron, abierto ? estilos.chevronAbierto : ""].join(" ")}
        />
      </button>

      <AnimatePresence>
        {abierto ? (
          <motion.ul
            id={idLista}
            role="listbox"
            aria-label={ariaLabel}
            className={[estilos.menu, haciaArriba ? estilos.menuArriba : estilos.menuAbajo].join(" ")}
            initial={{ opacity: 0, y: haciaArriba ? 4 : -4, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: haciaArriba ? 4 : -4, scale: 0.99 }}
            transition={{ duration: 0.13 }}
          >
            {opciones.map((op, idx) => {
              const seleccionada = op.valor === valor;
              const enfocada = idx === indiceActivo;
              return (
                <li
                  key={op.valor}
                  id={`${idLista}-op-${idx}`}
                  role="option"
                  aria-selected={seleccionada}
                >
                  <button
                    type="button"
                    className={[
                      estilos.opcion,
                      enfocada ? estilos.opcionEnfocada : "",
                      seleccionada ? estilos.opcionSeleccionada : "",
                    ].join(" ")}
                    onMouseEnter={() => setIndiceActivo(idx)}
                    onClick={() => {
                      onChange(op.valor);
                      setAbierto(false);
                    }}
                  >
                    <span className={estilos.opcionTextos}>
                      <span className={estilos.opcionEtiqueta}>{op.etiqueta}</span>
                      {op.detalle ? <span className={estilos.opcionDetalle}>{op.detalle}</span> : null}
                    </span>
                    {seleccionada ? <Icon nombre="check" tamano={14} className={estilos.iconoCheck} /> : null}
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
