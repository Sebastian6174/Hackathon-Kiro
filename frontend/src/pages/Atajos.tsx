// Tarea 8 · spec frontend-app · pantalla "4 · Atajos con gestos": lista de atajos, modo escucha y seguridad.
import { AnimatePresence, motion } from "framer-motion";
import { useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, type NombreIcono } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { Casilla } from "../components/ui/Casilla";
import { EstadoVacio } from "../components/ui/EstadoVacio";
import { Interruptor } from "../components/ui/Interruptor";
import { CONFIANZA_MINIMA, TEXTO_MODO_ESCUCHA } from "../data/mock";
import { useCerrarAlExterior } from "../hooks/useCerrarAlExterior";
import { formatearDecimal, textoUsos } from "../lib/texto";
import { useAppState } from "../state/AppState";
import estilos from "./Atajos.module.css";

const OPCIONES_NUEVO: { nombre: string; descripcion: string; icono: NombreIcono; ruta: string }[] = [
  { nombre: "Acción simple", descripcion: "Abrir una app, unas URL o una tecla", icono: "rayo", ruta: "/atajos/nuevo/aplicacion" },
  { nombre: "Flujo", descripcion: "Varios pasos unidos como nodos", icono: "flujos", ruta: "/flujos" },
];

export function Atajos() {
  const navegar = useNavigate();
  const { atajos, alternarAtajo, modoEscucha, alternarModoEscucha } = useAppState();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [confirmarFlujo, setConfirmarFlujo] = useState(true);
  const [sostener, setSostener] = useState(true);
  const [confianza, setConfianza] = useState(Math.round(CONFIANZA_MINIMA * 100));
  const ancla = useRef<HTMLDivElement>(null);
  useCerrarAlExterior(ancla, menuAbierto, () => setMenuAbierto(false));

  const abrir = (id: string, esFlujo: boolean, nombre: string) => {
    if (esFlujo) navegar(`/atajos/${id}/flujo`);
    else navegar("/atajos/nuevo/aplicacion", { state: { gesto: nombre } });
  };

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="Un gesto · una acción o un flujo"
        titulo="Atajos"
        acciones={
          <div className={estilos.menuAncla} ref={ancla}>
            <Boton variante="acento" onClick={() => setMenuAbierto((v) => !v)}>
              + Nuevo atajo
            </Boton>
            <AnimatePresence>
              {menuAbierto ? (
                <motion.div
                  className={estilos.menu}
                  role="menu"
                  initial={{ opacity: 0, scale: 0.92, y: -8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.92, y: -8 }}
                  transition={{ type: "spring", stiffness: 520, damping: 34 }}
                >
                  {OPCIONES_NUEVO.map((o) => (
                    <button
                      key={o.nombre}
                      type="button"
                      role="menuitem"
                      className={estilos.menuOpcion}
                      onClick={() => {
                        setMenuAbierto(false);
                        navegar(o.ruta);
                      }}
                    >
                      <span className={estilos.menuIcono}>
                        <Icon nombre={o.icono} tamano={18} />
                      </span>
                      <span className={estilos.menuTextos}>
                        <span className={estilos.menuNombre}>{o.nombre}</span>
                        <span className={estilos.menuDescripcion}>{o.descripcion}</span>
                      </span>
                    </button>
                  ))}
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        }
      />

      <div className={estilos.cuerpo}>
        <div className={estilos.lista}>
          {atajos.length === 0 ? (
            <EstadoVacio icono="rayo" titulo="Aún no tienes atajos" texto="Un atajo une un gesto tuyo con una acción o un flujo de varios pasos.">
              <Boton variante="acento" onClick={() => navegar("/atajos/nuevo/aplicacion")}>
                + Nuevo atajo
              </Boton>
            </EstadoVacio>
          ) : null}
          <AnimatePresence initial>
            {atajos.map((a, i) => (
              <motion.div
                key={a.id}
                layout
                className={[estilos.fila, a.activo ? "" : estilos.filaApagada].join(" ")}
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                transition={{ delay: i * 0.05, type: "spring", stiffness: 400, damping: 34 }}
              >
                <button
                  type="button"
                  className={estilos.filaBoton}
                  aria-label={`${a.nombre}: ${a.descripcion}. Abrir`}
                  onClick={() => abrir(a.id, a.esFlujo, a.nombre)}
                >
                  <span className={estilos.icono}>
                    <Icon nombre={a.esFlujo ? "flujos" : "mano"} tamano={26} />
                  </span>
                  <span className={estilos.textos}>
                    <span className={estilos.textoNombre}>{a.nombre}</span>
                    <span className={estilos.descripcion}>{a.descripcion}</span>
                  </span>
                  <span className={estilos.usos}>{textoUsos(a.usos)}</span>
                </button>
                <Interruptor activo={a.activo} onChange={() => alternarAtajo(a.id)} etiqueta={`Activar el atajo ${a.nombre}`} />
              </motion.div>
            ))}
          </AnimatePresence>

          {atajos.length > 0 ? (
            <motion.button
              type="button"
              className={estilos.anadir}
              onClick={() => navegar("/atajos/nuevo/aplicacion")}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.99 }}
            >
              <span className={estilos.anadirTexto}>+ Añadir atajo</span>
              <span className={estilos.anadirNota}>· acción simple o flujo</span>
            </motion.button>
          ) : null}
        </div>

        <aside className={estilos.panel} aria-label="Ajustes de los atajos">
          <section className={estilos.seccion}>
            <p className="rotulo">Modo escucha</p>
            <button
              type="button"
              className={[estilos.estadoEscucha, modoEscucha ? "" : estilos.estadoEscuchaPausa].join(" ")}
              onClick={alternarModoEscucha}
              aria-pressed={modoEscucha}
              title={modoEscucha ? "Pulsa para pausar" : "Pulsa para activar"}
            >
              <motion.span
                className={estilos.puntoEstado}
                animate={modoEscucha ? { scale: [1, 1.5, 1], opacity: [1, 0.5, 1] } : { scale: 1, opacity: 0.6 }}
                transition={{ duration: 1.6, repeat: modoEscucha ? Infinity : 0 }}
              />
              {modoEscucha ? "Activo" : "En pausa"}
            </button>
            <p className={estilos.textoPanel}>{TEXTO_MODO_ESCUCHA}</p>
          </section>

          <section className={[estilos.seccion, estilos.seccionLinea].join(" ")}>
            <p className="rotulo">Seguridad</p>
            <div className={estilos.opcion}>
              <span>Confirmar antes de un flujo</span>
              <Casilla marcada={confirmarFlujo} onChange={setConfirmarFlujo} etiqueta="Confirmar antes de un flujo" />
            </div>
            <div className={estilos.opcion}>
              <span>Sostener el gesto 1 s</span>
              <Casilla marcada={sostener} onChange={setSostener} etiqueta="Sostener el gesto 1 segundo" />
            </div>
            <div className={estilos.confianza}>
              <div className={estilos.confianzaFila}>
                <label htmlFor="confianza-minima">Confianza mínima</label>
                <span className={estilos.confianzaValor}>{formatearDecimal(confianza / 100)}</span>
              </div>
              <input
                id="confianza-minima"
                className={estilos.rango}
                type="range"
                min={50}
                max={99}
                value={confianza}
                style={{ "--llenado": `${((confianza - 50) / 49) * 100}%` } as CSSProperties}
                onChange={(e) => setConfianza(Number(e.target.value))}
              />
            </div>
          </section>


        </aside>
      </div>
    </div>
  );
}


