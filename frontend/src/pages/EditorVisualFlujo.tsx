// Tareas 10 y 15 · spec frontend-app · pantalla "7 · Editor visual de flujo": paleta de nodos, lienzo arrastrable e inspector.
// El lienzo ocupa todo el área visible y la paleta se arrastra con eventos de puntero (el arrastrar y soltar nativo de HTML5
// lo intercepta WebView2 en la app de escritorio de Tauri en Windows).
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { asociarAccion, listarGestos } from "../api/client";
import type { Gesto } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { Icon } from "../components/icons/Icon";
import { Boton } from "../components/ui/Boton";
import { CampoLinea } from "../components/ui/CampoLinea";
import { Interruptor } from "../components/ui/Interruptor";
import { Selector } from "../components/ui/Selector";
import { DATOS_DEMO } from "../data/config";
import { FLUJO_INICIAL, PLANTILLAS_NODO } from "../data/mock";
import { ALTO_NODO, ANCHO_NODO, agregarNodo, dimensionesLienzo, eliminarNodo, moverNodo, posicionEnLienzo, renombrarNodo, rutaConexion, superaUmbralArrastre } from "../lib/flujo";
import { ETIQUETA_NO_DISPONIBLE, armarPipeline, esDisponible } from "../lib/accionFlujo";
import { mensajePlayground } from "../lib/playground";
import { normalizar } from "../lib/texto";
import { useAppState } from "../state/AppState";
import type { CategoriaNodo, EstadoFlujo, NodoFlujo, PlantillaNodo } from "../types";
import estilos from "./EditorVisualFlujo.module.css";

const CATEGORIAS: CategoriaNodo[] = ["Disparador", "Aplicaciones", "Navegador", "Teclado", "Control", "Sistema"];
const NAVEGADORES = ["Chrome · perfil Univalle", "Firefox", "Edge", "Brave"] as const;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 1.5;
const PASO_SIMULACION_MS = 650;
/** Tiempo tras un arrastre durante el cual se ignora el clic que el navegador pueda disparar. */
const IGNORAR_CLIC_MS = 350;

interface ArrastrePaleta {
  plantilla: PlantillaNodo;
  px: number;
  py: number;
  activo: boolean;
}
interface Fantasma {
  plantilla: PlantillaNodo;
  x: number;
  y: number;
}

const FLUJO_VACIO: EstadoFlujo = {
  nodos: [{ id: "n1", plantilla: "gesto", tipo: "Disparador · gesto", titulo: "Elige un gesto", x: 174, y: 40 }],
  conexiones: [],
};

let contadorNodos = 100;

function plantillaDe(id: string): PlantillaNodo | undefined {
  return PLANTILLAS_NODO.find((p) => p.id === id);
}

function textoSalida(plantilla: string): string {
  if (plantilla === "gesto") return "Empieza el flujo cuando haces el gesto.";
  if (plantilla === "condicion") return "Sale por «Sí» o por «No» según la condición.";
  return "Pasa al siguiente nodo cuando la acción termina.";
}

/** Recorrido de la simulación: desde el disparador, siguiendo la rama «Sí» de las condiciones. */
function recorrido(flujo: EstadoFlujo): string[] {
  const inicio = flujo.nodos.find((n) => n.plantilla === "gesto") ?? flujo.nodos[0];
  if (!inicio) return [];
  const visitados: string[] = [];
  let actual: string | undefined = inicio.id;
  while (actual && !visitados.includes(actual)) {
    visitados.push(actual);
    const salidas = flujo.conexiones.filter((c) => c.desde === actual);
    const siguiente = salidas.find((c) => c.etiqueta === "Sí") ?? salidas[0];
    actual = siguiente?.hacia;
  }
  return visitados;
}

export function EditorVisualFlujo() {
  const { avisar } = useAppState();
  const navegar = useNavigate();
  const [gestos, setGestos] = useState<Gesto[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [flujo, setFlujo] = useState<EstadoFlujo>(DATOS_DEMO ? FLUJO_INICIAL : FLUJO_VACIO);
  const [seleccionado, setSeleccionado] = useState<string | null>(DATOS_DEMO ? "n3" : "n1");
  const [zoom, setZoom] = useState(1);
  const [busqueda, setBusqueda] = useState("");
  const [gestoIndice, setGestoIndice] = useState(0);
  const [soltando, setSoltando] = useState(false);
  const [fantasma, setFantasma] = useState<Fantasma | null>(null);
  const [visible, setVisible] = useState({ ancho: 0, alto: 0 });
  const [activos, setActivos] = useState<string | null>(null);
  const [simulando, setSimulando] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>(DATOS_DEMO ? { n3: "https://meet.google.com/abc-defg" } : {});
  const [navegador, setNavegador] = useState<string>(NAVEGADORES[0]);
  const [ventanaNueva, setVentanaNueva] = useState(true);
  const [esperarCarga, setEsperarCarga] = useState(true);

  const lienzo = useRef<HTMLDivElement>(null);
  const arrastre = useRef<{ id: string; px: number; py: number; nx: number; ny: number } | null>(null);
  const temporizador = useRef<number | null>(null);
  const limpiarArrastrePaleta = useRef<(() => void) | null>(null);
  const ignorarClicHasta = useRef(0);

  useEffect(
    () => () => {
      if (temporizador.current !== null) window.clearTimeout(temporizador.current);
      limpiarArrastrePaleta.current?.();
    },
    [],
  );

  // Mide el área visible del lienzo para que el contenido y la cuadrícula la cubran siempre.
  useEffect(() => {
    const marco = lienzo.current;
    if (!marco) return;
    const medir = () => setVisible({ ancho: marco.clientWidth, alto: marco.clientHeight });
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(marco);
    return () => observador.disconnect();
  }, []);

  const nodoSeleccionado = flujo.nodos.find((n) => n.id === seleccionado) ?? null;
  const plantillaSeleccionada = nodoSeleccionado ? plantillaDe(nodoSeleccionado.plantilla) : undefined;
  const gestoSeleccionado = gestos[gestoIndice];
  const gestoActual = gestoSeleccionado?.nombre ?? "Sin gesto";

  useEffect(() => {
    let vigente = true;
    listarGestos(usuarioActual())
      .then((r) => vigente && setGestos(r))
      .catch((e: unknown) => vigente && avisar(mensajePlayground(e, "No pudimos cargar tus gestos.")));
    return () => {
      vigente = false;
    };
  }, [avisar]);

  const guardar = async () => {
    if (!gestoSeleccionado) {
      avisar("Primero graba un gesto en Registrar seña y elígelo aquí.");
      return;
    }
    const ids = recorrido(flujo);
    const entradas = ids
      .map((nid) => flujo.nodos.find((n) => n.id === nid))
      .filter((n): n is NodoFlujo => n !== undefined && n.plantilla !== "gesto")
      .map((n) => ({
        clave: n.plantilla,
        valor: n.plantilla === "abrir-url" ? (urls[n.id] ?? "") : n.titulo === "Sin configurar" ? "" : n.titulo,
      }));
    const { accion, omitidos } = armarPipeline(entradas, gestoSeleccionado.nombre);
    if (!accion) {
      avisar("Ningún nodo se puede guardar: usa Abrir URL (https), Escribir texto, Hablar texto o Notificación.");
      return;
    }
    setGuardando(true);
    try {
      await asociarAccion(gestoSeleccionado.id, accion, usuarioActual());
      avisar(omitidos > 0 ? `Flujo guardado. ${omitidos} ${omitidos === 1 ? "nodo no se envió" : "nodos no se enviaron"}.` : "Flujo guardado");
      navegar("/atajos");
    } catch (e) {
      avisar(mensajePlayground(e, "No se pudo guardar el flujo."));
    } finally {
      setGuardando(false);
    }
  };

  const dimensiones = useMemo(() => dimensionesLienzo(flujo.nodos, visible, zoom), [flujo.nodos, visible, zoom]);

  const hojas = useMemo(
    () => flujo.nodos.filter((n) => n.plantilla !== "gesto" && !flujo.conexiones.some((c) => c.desde === n.id)),
    [flujo],
  );

  const plantillasVisibles = useMemo(() => {
    const buscado = normalizar(busqueda);
    return PLANTILLAS_NODO.filter((p) => !buscado || normalizar(p.nombre).includes(buscado));
  }, [busqueda]);

  const anadirDesdePlantilla = (plantilla: PlantillaNodo, opciones?: { posicion?: { x: number; y: number }; desdeId?: string }) => {
    contadorNodos += 1;
    const id = `n${contadorNodos}`;
    const origen = opciones?.desdeId ?? (opciones?.posicion ? undefined : (seleccionado ?? undefined));
    setFlujo((previo) => agregarNodo(previo, plantilla, id, { posicion: opciones?.posicion, desdeId: origen }));
    setSeleccionado(id);
  };

  // ------------------------------------------------------------ arrastrar nodos dentro del lienzo
  const alPresionar = (e: PointerEvent<HTMLDivElement>, nodo: NodoFlujo) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    arrastre.current = { id: nodo.id, px: e.clientX, py: e.clientY, nx: nodo.x, ny: nodo.y };
    setSeleccionado(nodo.id);
  };
  const alMover = (e: PointerEvent<HTMLDivElement>) => {
    const a = arrastre.current;
    if (!a) return;
    const x = a.nx + (e.clientX - a.px) / zoom;
    const y = a.ny + (e.clientY - a.py) / zoom;
    setFlujo((previo) => moverNodo(previo, a.id, x, y));
  };
  const alSoltar = () => {
    arrastre.current = null;
  };

  // ------------------------------------------------------------ arrastrar desde la paleta (eventos de puntero)
  const sobreElLienzo = (x: number, y: number): boolean => {
    const marco = lienzo.current;
    if (!marco) return false;
    const caja = marco.getBoundingClientRect();
    return x >= caja.left && x <= caja.right && y >= caja.top && y <= caja.bottom;
  };

  const alPresionarPlantilla = (e: PointerEvent<HTMLButtonElement>, plantilla: PlantillaNodo) => {
    if (e.button !== 0) return;
    limpiarArrastrePaleta.current?.();
    const estado: ArrastrePaleta = { plantilla, px: e.clientX, py: e.clientY, activo: false };
    const estiloAnterior = document.body.style.userSelect;

    const alMoverVentana = (ev: globalThis.PointerEvent) => {
      if (!estado.activo) {
        if (!superaUmbralArrastre(estado.px, estado.py, ev.clientX, ev.clientY)) return;
        estado.activo = true;
        document.body.style.userSelect = "none";
      }
      setFantasma({ plantilla, x: ev.clientX, y: ev.clientY });
      setSoltando(sobreElLienzo(ev.clientX, ev.clientY));
    };
    const terminar = (ev: globalThis.PointerEvent | null) => {
      window.removeEventListener("pointermove", alMoverVentana);
      window.removeEventListener("pointerup", alSoltarVentana);
      window.removeEventListener("pointercancel", alCancelarVentana);
      document.body.style.userSelect = estiloAnterior;
      limpiarArrastrePaleta.current = null;
      setFantasma(null);
      setSoltando(false);
      if (!estado.activo) return;
      ignorarClicHasta.current = performance.now() + IGNORAR_CLIC_MS;
      const marco = lienzo.current;
      if (ev && marco && sobreElLienzo(ev.clientX, ev.clientY)) {
        const posicion = posicionEnLienzo(ev.clientX, ev.clientY, marco.getBoundingClientRect(), { x: marco.scrollLeft, y: marco.scrollTop }, zoom);
        anadirDesdePlantilla(plantilla, { posicion, desdeId: seleccionado ?? undefined });
      }
    };
    const alSoltarVentana = (ev: globalThis.PointerEvent) => terminar(ev);
    const alCancelarVentana = () => terminar(null);

    window.addEventListener("pointermove", alMoverVentana);
    window.addEventListener("pointerup", alSoltarVentana);
    window.addEventListener("pointercancel", alCancelarVentana);
    limpiarArrastrePaleta.current = () => {
      window.removeEventListener("pointermove", alMoverVentana);
      window.removeEventListener("pointerup", alSoltarVentana);
      window.removeEventListener("pointercancel", alCancelarVentana);
      document.body.style.userSelect = estiloAnterior;
      limpiarArrastrePaleta.current = null;
    };
  };

  const alHacerClicPlantilla = (plantilla: PlantillaNodo) => {
    if (performance.now() < ignorarClicHasta.current) return; // el clic que sigue a un arrastre no agrega otro nodo
    anadirDesdePlantilla(plantilla);
  };
  // ------------------------------------------------------------ simulación del recorrido
  const probar = () => {
    if (simulando) return;
    const ruta = recorrido(flujo);
    if (ruta.length === 0) return;
    setSimulando(true);
    const paso = (i: number) => {
      if (i >= ruta.length) {
        setActivos(null);
        setSimulando(false);
        avisar(`Simulación completa: ${ruta.length} nodos`);
        return;
      }
      setActivos(ruta[i] ?? null);
      temporizador.current = window.setTimeout(() => paso(i + 1), PASO_SIMULACION_MS);
    };
    paso(0);
  };

  const eliminar = () => {
    if (!nodoSeleccionado || nodoSeleccionado.plantilla === "gesto") return;
    setFlujo((previo) => eliminarNodo(previo, nodoSeleccionado.id));
    setSeleccionado(null);
  };

  return (
    <div className={estilos.pagina}>
      <header className={estilos.barra}>
        <div className={estilos.titulo}>
          <Link to="/atajos" className={["rotulo", estilos.volver].join(" ")}>
            <Icon nombre="flechaIzq" tamano={14} />
            Atajos
          </Link>
          <h1 className={estilos.nombre}>{DATOS_DEMO ? "Iniciar clase" : "Nuevo flujo"}</h1>
        </div>
        <div className={estilos.gesto}>
          <Icon nombre="mano" tamano={18} />
          <span className={estilos.gestoNombre}>{gestoActual}</span>
          <button type="button" className={estilos.gestoCambiar} onClick={() => setGestoIndice((i) => (i + 1) % Math.max(1, gestos.length))}>
            cambiar
          </button>
        </div>
        <div className={estilos.espacio} />
        <div className={estilos.acciones}>
          <Boton variante="contorno" compacto icono="reproducir" disabled={simulando} onClick={probar}>
            {simulando ? "Probando…" : "Probar"}
          </Boton>
          <Boton variante="claro" compacto disabled={guardando} onClick={() => void guardar()}>
            Guardar
          </Boton>
        </div>
      </header>

      <div className={estilos.editor}>
        {/* ---------------- Paleta ---------------- */}
        <aside className={estilos.paleta} aria-label="Paleta de nodos">
          <label className={estilos.buscarNodo}>
            <Icon nombre="buscar" tamano={16} />
            <input
              className={estilos.buscarNodoEntrada}
              type="search"
              placeholder="Buscar nodo"
              aria-label="Buscar nodo"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </label>
          {CATEGORIAS.map((categoria) => {
            const items = plantillasVisibles.filter((p) => p.categoria === categoria);
            if (items.length === 0) return null;
            return (
              <div key={categoria} className={estilos.grupo}>
                <p className={estilos.grupoTitulo}>{categoria}</p>
                {items.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={estilos.plantilla}
                    onPointerDown={(e) => alPresionarPlantilla(e, p)}
                    onClick={() => alHacerClicPlantilla(p)}
                    aria-label={`Agregar nodo: ${p.nombre}`}
                  >
                    <Icon nombre={p.icono} tamano={16} />
                    <span className={estilos.plantillaNombre}>{p.nombre}</span>
                    <Icon nombre="mas" tamano={14} className={estilos.plantillaMas} />
                  </button>
                ))}
              </div>
            );
          })}
        </aside>

        {/* ---------------- Lienzo ---------------- */}
        <div className={estilos.lienzoMarco}>
          <div
            ref={lienzo}
            className={[estilos.lienzo, soltando ? estilos.lienzoSoltar : ""].join(" ")}
            style={{ backgroundSize: `${24 * zoom}px ${24 * zoom}px`, backgroundPosition: `${12 * zoom}px ${12 * zoom}px` }}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.fondo) setSeleccionado(null);
            }}
          >
            <div className={estilos.escala} data-fondo="true" style={{ width: dimensiones.ancho * zoom, height: dimensiones.alto * zoom }}>
              <div
                className={estilos.contenido}
                data-fondo="true"
                style={{ width: dimensiones.ancho, height: dimensiones.alto, transform: `scale(${zoom})` }}
              >
                <svg className={estilos.conexiones} width={dimensiones.ancho} height={dimensiones.alto} aria-hidden="true">
                  {flujo.conexiones.map((c) => {
                    const desde = flujo.nodos.find((n) => n.id === c.desde);
                    const hacia = flujo.nodos.find((n) => n.id === c.hacia);
                    if (!desde || !hacia) return null;
                    const { d } = rutaConexion(desde, hacia);
                    const encendida = activos === c.hacia;
                    return (
                      <path
                        key={`${c.desde}-${c.hacia}`}
                        d={d}
                        fill="none"
                        stroke={encendida ? "#d4ff3a" : "#3f3f46"}
                        strokeWidth={2}
                        strokeLinecap="round"
                        style={{ transition: "stroke 0.25s" }}
                      />
                    );
                  })}
                  {hojas.map((h) => (
                    <path
                      key={`hoja-${h.id}`}
                      d={`M ${h.x + ANCHO_NODO / 2} ${h.y + ALTO_NODO} V ${h.y + ALTO_NODO + 32}`}
                      stroke="#3f3f46"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      fill="none"
                    />
                  ))}
                </svg>

                {flujo.conexiones
                  .filter((c) => c.etiqueta)
                  .map((c) => {
                    const desde = flujo.nodos.find((n) => n.id === c.desde);
                    const hacia = flujo.nodos.find((n) => n.id === c.hacia);
                    if (!desde || !hacia) return null;
                    const { medio } = rutaConexion(desde, hacia);
                    const desplazamiento = hacia.x + ANCHO_NODO / 2 < desde.x + ANCHO_NODO / 2 ? -15 : 15;
                    return (
                      <span key={`etq-${c.desde}-${c.hacia}`} className={estilos.etiquetaRama} style={{ left: medio.x + desplazamiento, top: medio.y - 3 }}>
                        {c.etiqueta}
                      </span>
                    );
                  })}

                <AnimatePresence>
                  {flujo.nodos.map((n) => {
                    const plantilla = plantillaDe(n.plantilla);
                    const esDisparador = n.plantilla === "gesto";
                    const clases = [
                      estilos.nodo,
                      esDisparador ? estilos.nodoDisparador : "",
                      n.id === seleccionado ? estilos.nodoSeleccionado : "",
                      n.id === activos ? estilos.nodoActivo : "",
                    ].join(" ");
                    return (
                      <motion.div
                        key={n.id}
                        className={clases}
                        style={{ left: n.x, top: n.y }}
                        initial={{ opacity: 0, scale: 0.85 }}
                        animate={{ opacity: 1, scale: n.id === activos ? 1.04 : 1 }}
                        exit={{ opacity: 0, scale: 0.85 }}
                        transition={{ type: "spring", stiffness: 500, damping: 32 }}
                        onPointerDown={(e) => alPresionar(e, n)}
                        onPointerMove={alMover}
                        onPointerUp={alSoltar}
                        onPointerCancel={alSoltar}
                        role="button"
                        tabIndex={0}
                        aria-pressed={n.id === seleccionado}
                        aria-label={`${n.tipo}: ${n.titulo}`}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") setSeleccionado(n.id);
                          if ((e.key === "Delete" || e.key === "Backspace") && !esDisparador) {
                            setFlujo((previo) => eliminarNodo(previo, n.id));
                            setSeleccionado(null);
                          }
                        }}
                      >
                        {!esDisparador ? <span className={[estilos.puerto, estilos.puertoArriba].join(" ")} /> : null}
                        <span className={estilos.nodoIcono}>
                          <Icon nombre={plantilla?.icono ?? "rayo"} tamano={18} />
                        </span>
                        <span className={estilos.nodoTextos}>
                          <span className={estilos.nodoTipo}>{n.tipo}</span>
                          <span className={estilos.nodoTitulo}>{n.titulo}</span>
                          {!esDisponible(n.plantilla) && !esDisparador ? <span className={estilos.nodoTipo}>{ETIQUETA_NO_DISPONIBLE}</span> : null}
                        </span>
                        <span className={[estilos.puerto, estilos.puertoAbajo].join(" ")} />
                      </motion.div>
                    );
                  })}
                </AnimatePresence>

                {hojas.map((h) => {
                  const esperar = plantillaDe("esperar");
                  return (
                    <motion.button
                      key={`mas-${h.id}`}
                      type="button"
                      className={estilos.anadirNodo}
                      style={{ left: h.x + ANCHO_NODO / 2 - 14, top: h.y + ALTO_NODO + 32 }}
                      aria-label={`Agregar un nodo después de ${h.titulo}`}
                      onClick={() => esperar && anadirDesdePlantilla(esperar, { desdeId: h.id })}
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      whileHover={{ scale: 1.15 }}
                      whileTap={{ scale: 0.9 }}
                    >
                      +
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className={estilos.pie}>
            <div className={estilos.zoom} role="group" aria-label="Zoom del lienzo">
              <button type="button" className={estilos.zoomBoton} disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((z) => Math.max(ZOOM_MIN, Math.round((z - 0.1) * 10) / 10))} aria-label="Alejar">
                <Icon nombre="menos" tamano={16} />
              </button>
              <span className={estilos.zoomValor}>{Math.round(zoom * 100)} %</span>
              <button type="button" className={estilos.zoomBoton} disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((z) => Math.min(ZOOM_MAX, Math.round((z + 0.1) * 10) / 10))} aria-label="Acercar">
                <Icon nombre="mas" tamano={16} />
              </button>
            </div>
            <p className={estilos.pista}>Arrastra nodos desde la paleta y suéltalos en el lienzo. Mueve los nodos para ordenarlos.</p>
          </div>
        </div>
        {/* ---------------- Inspector ---------------- */}
        <aside className={estilos.inspector} aria-label="Nodo seleccionado">
          <AnimatePresence mode="wait" initial={false}>
            {nodoSeleccionado ? (
              <motion.div
                key={nodoSeleccionado.id}
                style={{ display: "flex", flexDirection: "column", gap: 20, flex: 1 }}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.16 }}
              >
                <div className={estilos.inspectorTitulo}>
                  <p className="rotulo">Nodo seleccionado</p>
                  <h2 className={estilos.inspectorNombre}>{plantillaSeleccionada?.nombre ?? nodoSeleccionado.tipo}</h2>
                </div>

                {nodoSeleccionado.plantilla === "abrir-url" ? (
                  <>
                    <Selector etiqueta="Navegador" caja opciones={NAVEGADORES} valor={navegador} onChange={setNavegador} />
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <label className="rotulo" htmlFor="inspector-url">
                        URL
                      </label>
                      <textarea
                        id="inspector-url"
                        className={estilos.areaUrl}
                        rows={2}
                        spellCheck={false}
                        value={urls[nodoSeleccionado.id] ?? "https://"}
                        onChange={(e) => setUrls((previas) => ({ ...previas, [nodoSeleccionado.id]: e.target.value }))}
                      />
                    </div>
                    <div className={estilos.inspectorAjuste}>
                      <span>Ventana nueva</span>
                      <Interruptor activo={ventanaNueva} onChange={setVentanaNueva} etiqueta="Ventana nueva" />
                    </div>
                    <div className={estilos.inspectorAjuste}>
                      <span>Esperar a que cargue</span>
                      <Interruptor activo={esperarCarga} onChange={setEsperarCarga} etiqueta="Esperar a que cargue" />
                    </div>
                  </>
                ) : (
                  <CampoLinea
                    etiqueta="Nombre"
                    caja
                    valor={nodoSeleccionado.titulo}
                    onChange={(v) => setFlujo((previo) => renombrarNodo(previo, nodoSeleccionado.id, v))}
                  />
                )}

                <div className={estilos.divisor} />
                <div className={estilos.salida}>
                  <p className="rotulo">Salida</p>
                  <p className={estilos.salidaTexto}>{textoSalida(nodoSeleccionado.plantilla)}</p>
                  {!esDisponible(nodoSeleccionado.plantilla) && nodoSeleccionado.plantilla !== "gesto" ? (
                    <p className={estilos.salidaTexto}>{ETIQUETA_NO_DISPONIBLE}: este nodo no está en la lista blanca y no se envía al guardar.</p>
                  ) : null}
                </div>

                <div className={estilos.relleno} />
                <button
                  type="button"
                  className={estilos.eliminar}
                  disabled={nodoSeleccionado.plantilla === "gesto"}
                  title={nodoSeleccionado.plantilla === "gesto" ? "El disparador no se puede eliminar" : undefined}
                  onClick={eliminar}
                >
                  <Icon nombre="papelera" tamano={18} />
                  Eliminar nodo
                </button>
              </motion.div>
            ) : (
              <motion.p key="vacio" className={estilos.vacio} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                Selecciona un nodo del lienzo para ver y cambiar sus opciones.
              </motion.p>
            )}
          </AnimatePresence>
        </aside>
      </div>
      {fantasma
        ? createPortal(
            <div className={estilos.fantasma} style={{ left: fantasma.x, top: fantasma.y }} aria-hidden="true">
              <Icon nombre={fantasma.plantilla.icono} tamano={16} />
              {fantasma.plantilla.nombre}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}


