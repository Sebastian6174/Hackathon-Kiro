// Tarea 8 · spec frontend-app · pantalla "4 · Atajos con gestos": lista de atajos, modo escucha y seguridad.
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { ejecutarAccion, listarGestos } from "../api/client";
import type { Gesto, ResultadoEjecucion } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { Icon, type NombreIcono } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { Casilla } from "../components/ui/Casilla";
import { EstadoVacio } from "../components/ui/EstadoVacio";
import { CONFIANZA_MINIMA, TEXTO_MODO_ESCUCHA } from "../data/mock";
import { useCerrarAlExterior } from "../hooks/useCerrarAlExterior";
import { descripcionAccion, mensajePlayground } from "../lib/playground";
import { formatearDecimal } from "../lib/texto";
import { useAppState } from "../state/AppState";
import estilos from "./Atajos.module.css";

const OPCIONES_NUEVO: { nombre: string; descripcion: string; icono: NombreIcono; ruta: string }[] = [
  { nombre: "Acción simple", descripcion: "Mostrar un texto o abrir una o varias páginas", icono: "rayo", ruta: "/atajos/nuevo/navegador" },
  { nombre: "Flujo", descripcion: "Varios pasos unidos como nodos", icono: "flujos", ruta: "/flujos" },
];

export function Atajos() {
  const navegar = useNavigate();
  const { avisar, modoEscucha, alternarModoEscucha } = useAppState();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [confirmarFlujo, setConfirmarFlujo] = useState(true);
  const [sostener, setSostener] = useState(true);
  const [confianza, setConfianza] = useState(Math.round(CONFIANZA_MINIMA * 100));
  const ancla = useRef<HTMLDivElement>(null);
  const [gestos, setGestos] = useState<Gesto[]>([]);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  const [mensajeError, setMensajeError] = useState("");
  const [recarga, setRecarga] = useState(0);
  const [porConfirmar, setPorConfirmar] = useState<{ gesto: Gesto; accionId: string; mensaje: string } | null>(null);
  const [segundos, setSegundos] = useState(2);

  useEffect(() => {
    let vigente = true;
    setEstado("cargando");
    listarGestos(usuarioActual())
      .then((r) => {
        if (!vigente) return;
        setGestos(r);
        setEstado("listo");
      })
      .catch((e: unknown) => {
        if (!vigente) return;
        setMensajeError(mensajePlayground(e, "No pudimos cargar tus atajos."));
        setEstado("error");
      });
    return () => {
      vigente = false;
    };
  }, [recarga]);

  const mostrarResultado = useCallback(
    (r: ResultadoEjecucion) => {
      if (r.resultado?.tipo === "url") window.open(r.resultado.url, "_blank", "noopener,noreferrer");
      avisar(r.mensaje);
    },
    [avisar],
  );

  const probar = async (gesto: Gesto) => {
    if (!gesto.accion) return;
    try {
      const r = await ejecutarAccion(gesto.accion.id, { gesto_id: gesto.id }, usuarioActual());
      if (r.estado === "requiere_confirmacion") {
        setSegundos(2);
        setPorConfirmar({ gesto, accionId: gesto.accion.id, mensaje: r.mensaje });
      } else {
        mostrarResultado(r);
      }
    } catch (e) {
      avisar(mensajePlayground(e, "No se pudo ejecutar la acción."));
    }
  };

  // Aviso de 2 s antes de ejecutar webhook o pipeline; Cancelar lo detiene y queda en el historial.
  useEffect(() => {
    if (!porConfirmar) return;
    if (segundos <= 0) {
      const { gesto, accionId } = porConfirmar;
      setPorConfirmar(null);
      ejecutarAccion(accionId, { confirmado: true, gesto_id: gesto.id }, usuarioActual())
        .then(mostrarResultado)
        .catch((e: unknown) => avisar(mensajePlayground(e, "No se pudo ejecutar la acción.")));
      return;
    }
    const t = setTimeout(() => setSegundos((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [porConfirmar, segundos, mostrarResultado, avisar]);

  const cancelar = () => {
    if (!porConfirmar) return;
    const { gesto, accionId } = porConfirmar;
    setPorConfirmar(null);
    ejecutarAccion(accionId, { cancelado: true, gesto_id: gesto.id }, usuarioActual())
      .then(() => avisar("Acción cancelada."))
      .catch((e: unknown) => avisar(mensajePlayground(e, "No se pudo registrar la cancelación.")));
  };
  useCerrarAlExterior(ancla, menuAbierto, () => setMenuAbierto(false));

  const abrir = (g: Gesto) => navegar("/atajos/nuevo/navegador", { state: { gesto: g.nombre, gestoId: g.id } });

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
          {porConfirmar ? (
            <div className={estilos.confirmar} role="alertdialog" aria-live="assertive" aria-label="Confirmar acción">
              <span>
                {porConfirmar.mensaje} Se ejecuta «{porConfirmar.gesto.nombre}» en {segundos} s.
              </span>
              <Boton variante="contorno" compacto onClick={cancelar}>
                Cancelar
              </Boton>
            </div>
          ) : null}
          {estado === "cargando" ? <EstadoVacio icono="rayo" titulo="Cargando tus atajos…" /> : null}
          {estado === "error" ? (
            <EstadoVacio icono="rayo" tono="error" titulo={mensajeError}>
              <Boton variante="acento" onClick={() => setRecarga((n) => n + 1)}>
                Reintentar
              </Boton>
            </EstadoVacio>
          ) : null}
          {estado === "listo" && gestos.length === 0 ? (
            <EstadoVacio icono="rayo" titulo="Aún no tienes atajos" texto="Graba un gesto en Registrar seña y luego dale una acción aquí.">
              <Boton variante="acento" onClick={() => navegar("/registrar")}>
                Registrar un gesto
              </Boton>
            </EstadoVacio>
          ) : null}
          <AnimatePresence initial>
            {estado === "listo"
              ? gestos.map((g, i) => (
                  <motion.div
                    key={g.id}
                    layout
                    className={estilos.fila}
                    initial={{ opacity: 0, x: -16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 16 }}
                    transition={{ delay: i * 0.05, type: "spring", stiffness: 400, damping: 34 }}
                  >
                    <button
                      type="button"
                      className={estilos.filaBoton}
                      aria-label={`${g.nombre}: ${descripcionAccion(g.accion?.accion)}. Abrir`}
                      onClick={() => abrir(g)}
                    >
                      <span className={estilos.icono}>
                        <Icon nombre={g.accion?.accion.tipo === "pipeline" ? "flujos" : "mano"} tamano={26} />
                      </span>
                      <span className={estilos.textos}>
                        <span className={estilos.textoNombre}>{g.nombre}</span>
                        <span className={estilos.descripcion}>{descripcionAccion(g.accion?.accion)}</span>
                      </span>
                    </button>
                    {g.accion ? (
                      <Boton variante="contorno" compacto onClick={() => void probar(g)}>
                        Probar
                      </Boton>
                    ) : null}
                  </motion.div>
                ))
              : null}
          </AnimatePresence>
          {estado === "listo" && gestos.length > 0 ? (
            <motion.button
              type="button"
              className={estilos.anadir}
              onClick={() => navegar("/atajos/nuevo/navegador")}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.99 }}
            >
              <span className={estilos.anadirTexto}>+ Añadir atajo</span>
              <span className={estilos.anadirNota}>· texto o páginas</span>
            </motion.button>
          ) : null}        </div>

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


