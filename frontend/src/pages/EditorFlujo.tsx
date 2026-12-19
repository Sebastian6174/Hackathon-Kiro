// Tarea 9 · spec frontend-app · pantalla "5 · Editor de flujo": pasos en orden y catálogo de acciones disponibles.
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { asociarAccion, listarGestos } from "../api/client";
import type { Gesto } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { Selector } from "../components/ui/Selector";
import { ETIQUETA_NO_DISPONIBLE, armarPipeline, esDisponible } from "../lib/accionFlujo";
import { mensajePlayground } from "../lib/playground";
import { EstadoVacio } from "../components/ui/EstadoVacio";
import { DATOS_DEMO } from "../data/config";
import { PASOS_INICIALES, PLANTILLAS_PASO } from "../data/mock";
import { agregarPaso, quitarPaso } from "../lib/flujo";
import { useAppState } from "../state/AppState";
import estilos from "./EditorFlujo.module.css";

const PASO_PRUEBA_MS = 750;
let contadorPasos = 100;

export function EditorFlujo() {
  const navegar = useNavigate();
  const { id } = useParams();
  const { avisar } = useAppState();
  const nombre = "Nuevo flujo";
  const [pasos, setPasos] = useState(DATOS_DEMO ? PASOS_INICIALES : []);
  // -1 = sin prueba; 0 = disparador; 1..n = paso en curso; n+1 = terminó
  const [progreso, setProgreso] = useState(-1);
  const [probado, setProbado] = useState<number | null>(null);
  const temporizador = useRef<number | null>(null);
  const [gestos, setGestos] = useState<Gesto[]>([]);
  const [gestoNombre, setGestoNombre] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vigente = true;
    listarGestos(usuarioActual())
      .then((r) => {
        if (!vigente) return;
        setGestos(r);
        setGestoNombre((actual) => actual || (r.find((g) => g.id === id) ?? r[0])?.nombre || "");
      })
      .catch((e: unknown) => vigente && avisar(mensajePlayground(e, "No pudimos cargar tus gestos.")));
    return () => {
      vigente = false;
    };
  }, [id, avisar]);

  const guardar = async () => {
    const gesto = gestos.find((g) => g.nombre === gestoNombre);
    if (!gesto) {
      avisar("Primero graba un gesto en Registrar seña y elígelo aquí.");
      return;
    }
    const { accion, omitidos } = armarPipeline(
      pasos.map((p) => ({ clave: p.tipo, valor: p.detalle })),
      gestoNombre,
    );
    if (!accion) {
      avisar("Ningún paso se puede guardar: usa texto, voz o una dirección https.");
      return;
    }
    setGuardando(true);
    try {
      await asociarAccion(gesto.id, accion, usuarioActual());
      avisar(omitidos > 0 ? `Flujo guardado. ${omitidos} ${omitidos === 1 ? "paso no se envió" : "pasos no se enviaron"}.` : `Flujo «${nombre}» guardado`);
      navegar("/atajos");
    } catch (e) {
      avisar(mensajePlayground(e, "No se pudo guardar el flujo."));
    } finally {
      setGuardando(false);
    }
  };

  useEffect(
    () => () => {
      if (temporizador.current !== null) window.clearTimeout(temporizador.current);
    },
    [],
  );

  const probando = progreso >= 0 && progreso <= pasos.length;

  const avanzar = (actual: number, total: number) => {
    setProgreso(actual);
    if (actual > total) {
      setProbado(total);
      temporizador.current = window.setTimeout(() => setProgreso(-1), 900);
      return;
    }
    temporizador.current = window.setTimeout(() => avanzar(actual + 1, total), PASO_PRUEBA_MS);
  };

  const probarFlujo = () => {
    if (probando || pasos.length === 0) return;
    setProbado(null);
    avanzar(0, pasos.length);
  };

  const anadir = (indice: number) => {
    const plantilla = PLANTILLAS_PASO[indice];
    if (!plantilla) return;
    contadorPasos += 1;
    setPasos((previos) => agregarPaso(previos, plantilla, `p${contadorPasos}`));
    setProbado(null);
  };

  const textoPrueba = probando
    ? progreso === 0
      ? "Simulando… esperando el gesto."
      : `Simulando paso ${Math.min(progreso, pasos.length)} de ${pasos.length}…`
    : probado !== null
      ? `Simulación completa: ${probado} de ${probado} pasos.`
      : "Aún no se ha probado este flujo.";

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="← Atajos"
        volverA="/atajos"
        titulo={nombre}
        acciones={
          <>
            <Boton variante="contorno" icono="reproducir" disabled={probando} onClick={probarFlujo}>
              Probar flujo
            </Boton>
            <Boton variante="claro" disabled={guardando} onClick={() => void guardar()}>
              Guardar
            </Boton>
          </>
        }
      />

      <div className={estilos.cuerpo}>
        <div className={estilos.pasos}>
          <motion.div
            className={[estilos.disparador, progreso === 0 ? estilos.disparadorActivo : ""].join(" ")}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <span className={estilos.disparadorIcono}>
              <Icon nombre="mano" tamano={24} />
            </span>
            <span className={estilos.disparadorTextos}>
              <span className="rotulo">Cuando hago el gesto</span>
              <span className={estilos.disparadorNombre}>{gestoNombre || "Sin gesto"}</span>
              {gestos.length > 0 ? <Selector etiqueta="Gesto" caja opciones={gestos.map((g) => g.nombre)} valor={gestoNombre} onChange={setGestoNombre} /> : null}
            </span>
            <button type="button" className={estilos.regrabar} onClick={() => navegar("/registrar")}>
              Regrabar
            </button>
          </motion.div>

          <AnimatePresence initial>
            {pasos.map((paso, i) => {
              const numero = i + 1;
              const hecho = progreso > numero;
              const activo = progreso === numero;
              const ultimo = i === pasos.length - 1;
              return (
                <motion.div
                  key={paso.id}
                  layout
                  className={estilos.paso}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 24, height: 0 }}
                  transition={{ type: "spring", stiffness: 420, damping: 34, delay: i < 5 ? i * 0.06 : 0 }}
                >
                  <div className={estilos.riel}>
                    <span className={estilos.lineaArriba}>
                      <motion.span className={estilos.lineaRelleno} animate={{ height: progreso >= numero ? "100%" : "0%" }} style={{ display: "block" }} />
                    </span>
                    <motion.span
                      className={estilos.numero}
                      animate={{
                        backgroundColor: hecho || activo ? "#d4ff3a" : "#1c1c21",
                        color: hecho || activo ? "#0e0e11" : "#f4f4f5",
                        scale: activo ? 1.14 : 1,
                      }}
                      transition={{ type: "spring", stiffness: 500, damping: 24 }}
                    >
                      {hecho ? <Icon nombre="check" tamano={16} /> : numero}
                    </motion.span>
                    {!ultimo ? (
                      <span className={estilos.lineaAbajo}>
                        <motion.span className={estilos.lineaRelleno} animate={{ height: progreso > numero ? "100%" : "0%" }} style={{ display: "block" }} />
                      </span>
                    ) : null}
                  </div>
                  <div className={estilos.detalle}>
                    <span className="rotulo">{paso.rotulo}</span>
                    <span className={estilos.pasoTitulo}>{paso.titulo}</span>
                    {esDisponible(paso.tipo) ? (
                      <input
                        className={estilos.pasoCodigo}
                        aria-label={`Contenido del paso ${numero}`}
                        value={paso.detalle}
                        onChange={(e) => setPasos((previos) => previos.map((p) => (p.id === paso.id ? { ...p, detalle: e.target.value } : p)))}
                      />
                    ) : (
                      <>
                        <span className={estilos.pasoCodigo}>{paso.detalle}</span>
                        <span className="rotulo">{ETIQUETA_NO_DISPONIBLE} · no se envía</span>
                      </>
                    )}
                    <button
                      type="button"
                      className={estilos.quitar}
                      aria-label={`Quitar el paso ${numero}: ${paso.titulo}`}
                      onClick={() => setPasos((previos) => quitarPaso(previos, paso.id))}
                    >
                      <Icon nombre="papelera" tamano={18} />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          {pasos.length === 0 ? (
            <EstadoVacio icono="flujos" titulo="Este flujo no tiene pasos" texto="Elige una acción de la lista de la derecha o añade un primer paso.">
              <Boton variante="acento" onClick={() => anadir(5)}>
                + Añadir paso
              </Boton>
            </EstadoVacio>
          ) : (
            <motion.button layout type="button" className={estilos.anadirPaso} onClick={() => anadir(5)} whileTap={{ scale: 0.97 }}>
              + Añadir paso
            </motion.button>
          )}
        </div>

        <aside className={estilos.panel} aria-label="Acciones disponibles">
          <div className={estilos.acciones}>
            <p className={["rotulo", estilos.accionesRotulo].join(" ")}>Acciones disponibles</p>
            {PLANTILLAS_PASO.map((p, i) => (
              <motion.button
                key={p.tipo}
                type="button"
                className={estilos.accion}
                onClick={() => anadir(i)}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.1 + i * 0.04 }}
                whileTap={{ scale: 0.985 }}
                aria-label={`Agregar paso: ${p.rotulo}`}
              >
                <span>{p.rotulo}</span>
                <span className={estilos.accionMas} aria-hidden="true">
                  +
                </span>
              </motion.button>
            ))}
          </div>

          <div className={estilos.prueba}>
            <p className="rotulo">Prueba</p>
            <p className={estilos.pruebaTexto} aria-live="polite">
              {textoPrueba}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}



