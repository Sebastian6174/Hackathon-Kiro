// Tareas 10 y 15 · spec frontend-app · pantalla "7 · Editor visual de flujo": paleta de nodos, lienzo arrastrable,
// selector de gesto dentro del flujo, menú en botones +, ramas Sí/No en Condición, conexión directa de nodos sueltos
// y ejecución real de apps, URLs, condiciones y repetidores.
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { asociarAccion, listarGestos, listarServidoresMcp, type ServidorMcpApi } from "../api/client";
import type { Gesto } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { Icon } from "../components/icons/Icon";
import { Boton } from "../components/ui/Boton";
import { CampoLinea } from "../components/ui/CampoLinea";
import { Interruptor } from "../components/ui/Interruptor";
import { Selector } from "../components/ui/Selector";
import { APLICACIONES_DETECTADAS, NAVEGADORES_DETECTADOS, PLANTILLAS_NODO } from "../data/mock";
import { armarPipeline } from "../lib/accionFlujo";
import {
  esComandoVozId,
  listarComandosVoz,
  reproducirComandoVoz,
  type ComandoVoz,
} from "../lib/comandosVoz";
import { crearAdaptadorReal, ejecutarFlujo, normalizarUrl } from "../lib/ejecutorFlujo";
import {
  esAppEscritorio,
  guardarAccionEscritorio,
  listarAplicacionesWindows,
  obtenerAccionEscritorio,
  type AppInstalada,
} from "../lib/escritorio";
import {
  ALTO_NODO,
  ANCHO_NODO,
  actualizarNodo,
  agregarNodo,
  conectarNodos,
  desconectarNodos,
  dimensionesLienzo,
  eliminarNodo,
  moverNodo,
  posicionEnLienzo,
  rutaConexion,
  superaUmbralArrastre,
} from "../lib/flujo";
import {
  eliminarFlujoGuardado,
  guardarBorradorFlujo,
  guardarFlujoGuardado,
  leerBorradorFlujo,
  limpiarBorradorFlujo,
  listarFlujosGuardados,
  obtenerFlujoGuardado,
  type FlujoGuardado,
} from "../lib/flujosGuardados";
import { useCerrarAlExterior } from "../hooks/useCerrarAlExterior";
import { mensajePlayground } from "../lib/playground";
import { normalizar } from "../lib/texto";
import { useAppState } from "../state/AppState";
import type { CategoriaNodo, ConfigNodoFlujo, EstadoFlujo, MetodoApi, NodoFlujo, PlantillaNodo } from "../types";
import estilos from "./EditorVisualFlujo.module.css";

const CATEGORIAS: CategoriaNodo[] = ["Disparador", "Aplicaciones", "Navegador", "Teclado", "Control", "Sistema"];
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 1.5;
const IGNORAR_CLIC_MS = 350;

const ACCIONES_RAMA = PLANTILLAS_NODO.filter((p) => p.id !== "gesto");
const TIPOS_CONDICION = [
  { id: "app_abierta", etiqueta: "¿Aplicación abierta?" },
  { id: "hora_antes", etiqueta: "¿Antes de cierta hora?" },
  { id: "hora_despues", etiqueta: "¿Después de cierta hora?" },
] as const;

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
interface MenuMas {
  desdeId: string;
  etiqueta?: "Sí" | "No";
  x: number;
  y: number;
}
interface ConexionEnCurso {
  desdeId: string;
  etiqueta?: "Sí" | "No";
  origenX: number;
  origenY: number;
  cursorX: number;
  cursorY: number;
  arrastrando: boolean;
}
interface ImanConexion {
  desdeId: string;
  haciaId: string | null;
  etiqueta?: "Sí" | "No";
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  targetX: number;
  targetY: number;
}

const RADIO_IMAN_PX = 94;

/** Verifica si `candidatoId` es descendiente de `raizId` para evitar ciclos al imantar cajas. */
function esDescendiente(flujoActual: EstadoFlujo, raizId: string, candidatoId: string): boolean {
  const visitados = new Set<string>();
  const cola = [raizId];
  while (cola.length > 0) {
    const actual = cola.shift()!;
    if (actual === candidatoId) return true;
    if (visitados.has(actual)) continue;
    visitados.add(actual);
    for (const c of flujoActual.conexiones) {
      if (c.desde === actual) cola.push(c.hacia);
    }
  }
  return false;
}

/** Busca el botón "+" abierto más cercano al punto superior de la caja arrastrada. */
function buscarImanCercano(
  flujoActual: EstadoFlujo,
  puntoX: number,
  puntoY: number,
  haciaId: string | null,
): ImanConexion | null {
  let mejor: { iman: ImanConexion; dist: number } | null = null;

  const evaluar = (
    desdeId: string,
    etiqueta: "Sí" | "No" | undefined,
    sx: number,
    sy: number,
    targetX: number,
    targetY: number,
  ) => {
    if (haciaId) {
      if (desdeId === haciaId) return;
      if (esDescendiente(flujoActual, haciaId, desdeId)) return;
      if (flujoActual.conexiones.some((c) => c.desde === desdeId && c.hacia === haciaId && c.etiqueta === etiqueta)) {
        return;
      }
    }
    const dist = Math.hypot(puntoX - targetX, puntoY - targetY);
    if (dist <= RADIO_IMAN_PX && (!mejor || dist < mejor.dist)) {
      mejor = {
        dist,
        iman: {
          desdeId,
          haciaId,
          etiqueta,
          sx,
          sy,
          ex: puntoX,
          ey: puntoY,
          targetX,
          targetY,
        },
      };
    }
  };

  for (const n of flujoActual.nodos) {
    if (n.plantilla === "condicion") {
      const cx = n.x + ANCHO_NODO / 2;
      const sy = n.y + ALTO_NODO;
      const ey = sy + 64;
      const tieneSi = flujoActual.conexiones.some((c) => c.desde === n.id && c.etiqueta === "Sí");
      const tieneNo = flujoActual.conexiones.some((c) => c.desde === n.id && c.etiqueta === "No");
      if (!tieneSi) {
        evaluar(n.id, "Sí", n.x + ANCHO_NODO * 0.28, sy, Math.max(24, cx - 96), ey + 14);
      }
      if (!tieneNo) {
        evaluar(n.id, "No", n.x + ANCHO_NODO * 0.72, sy, cx + 96, ey + 14);
      }
    } else {
      const tieneSalida = flujoActual.conexiones.some((c) => c.desde === n.id);
      if (!tieneSalida) {
        const sx = n.x + ANCHO_NODO / 2;
        const sy = n.y + ALTO_NODO;
        evaluar(n.id, undefined, sx, sy, sx, sy + 50);
      }
    }
  }

  return mejor ? (mejor as { iman: ImanConexion; dist: number }).iman : null;
}

const FLUJO_BASE: EstadoFlujo = {
  nodos: [{ id: "n1", plantilla: "gesto", tipo: "Disparador · opcional", titulo: "Sin asignar (reutilizable)", x: 260, y: 40, config: {} }],
  conexiones: [],
};

let contadorNodos = 100;

function plantillaDe(id: string): PlantillaNodo | undefined {
  return PLANTILLAS_NODO.find((p) => p.id === id);
}

function configInicialPara(plantillaId: string): { titulo: string; config: ConfigNodoFlujo } {
  switch (plantillaId) {
    case "abrir-url":
      return { titulo: "https://", config: { url: "https://", navegador: "chrome", ventanaNueva: true, incognito: false } };
    case "buscar-web":
      return { titulo: "Buscar en Google", config: { consulta: "", navegador: "chrome", ventanaNueva: true } };
    case "atajo-teclado":
      return { titulo: "→", config: { combinacion: "→" } };
    case "escribir":
      return { titulo: "Hola", config: { texto: "Hola" } };
    case "hablar":
      return { titulo: "Flujo listo", config: { texto: "Flujo listo" } };
    case "notificacion":
      return { titulo: "Acción completada", config: { texto: "Acción completada" } };
    case "esperar":
      return { titulo: "Esperar 1 s", config: { segundos: 1 } };
    case "condicion":
      return { titulo: "¿Antes de las 12?", config: { tipoCondicion: "hora_antes", hora: 12 } };
    case "repetir":
      return { titulo: "Repetir 2 veces", config: { veces: 2, pausaEntreMs: 300 } };
    case "comando":
      return { titulo: "echo hola", config: { comando: "echo hola" } };
    case "peticion-api":
      return {
        titulo: "GET API",
        config: {
          metodoApi: "GET",
          url: "https://",
          cabecerasApi: "",
          cuerpoApi: "",
          extraerApi: "",
          mostrarRespuesta: true,
        },
      };
    case "herramienta-mcp":
      return {
        titulo: "Herramienta MCP",
        config: {
          mcpServidorId: "",
          mcpServidorNombre: "",
          mcpHerramienta: "",
          mcpArgumentos: "{}",
          mostrarRespuesta: true,
        },
      };
    case "agente-ia":
      return {
        titulo: "Agente Skydive",
        config: {
          agenteObjetivo: "Mira mi pantalla y dime qué tengo abierto.",
          agenteModoSkydive: true,
          mostrarRespuesta: true,
        },
      };
    default:
      return { titulo: "Sin configurar", config: {} };
  }
}

function textoSalida(plantilla: string): string {
  if (plantilla === "gesto") return "Empieza el flujo cuando haces el gesto seleccionado.";
  if (plantilla === "condicion") return "Evalúa la condición en vivo y sigue por «Sí» o por «No».";
  if (plantilla === "repetir") return "Ejecuta toda la rama conectada debajo el número de veces indicado.";
  return "Pasa al siguiente nodo cuando esta acción termina.";
}

function curvaBezier(sx: number, sy: number, ex: number, ey: number): string {
  const dy = Math.max(28, Math.abs(ey - sy) / 2);
  return `M ${sx} ${sy} C ${sx} ${sy + dy}, ${ex} ${ey - dy}, ${ex} ${ey}`;
}

function puntoSalidaDeNodo(nodo: NodoFlujo, etiqueta?: "Sí" | "No"): { x: number; y: number } {
  if (nodo.plantilla === "condicion") {
    if (etiqueta === "Sí") return { x: nodo.x + ANCHO_NODO * 0.28, y: nodo.y + ALTO_NODO };
    if (etiqueta === "No") return { x: nodo.x + ANCHO_NODO * 0.72, y: nodo.y + ALTO_NODO };
  }
  return { x: nodo.x + ANCHO_NODO / 2, y: nodo.y + ALTO_NODO };
}

export function EditorVisualFlujo() {
  const { avisar } = useAppState();
  const navegar = useNavigate();
  const ubicacion = useLocation();
  const enEscritorio = esAppEscritorio();
  const estadoRuta = ubicacion.state as { gestoId?: string; flujoId?: string } | null;

  const [gestos, setGestos] = useState<Gesto[]>([]);
  const [comandosVoz] = useState<ComandoVoz[]>(() => listarComandosVoz());
  const [flujosGuardados, setFlujosGuardados] = useState<FlujoGuardado[]>(() => listarFlujosGuardados());
  const [flujoGuardadoId, setFlujoGuardadoId] = useState<string | null>(estadoRuta?.flujoId ?? null);
  const [menuFlujosAbierto, setMenuFlujosAbierto] = useState(false);
  const anclaFlujos = useRef<HTMLDivElement>(null);
  const [oyendoVoz, setOyendoVoz] = useState(false);
  const [gestoId, setGestoId] = useState<string>(estadoRuta?.gestoId ?? "");
  const [nombreFlujo, setNombreFlujo] = useState("Nuevo flujo");
  const [guardando, setGuardando] = useState(false);
  const [flujo, setFlujo] = useState<EstadoFlujo>(FLUJO_BASE);
  const [inicializado, setInicializado] = useState(false);
  const [seleccionado, setSeleccionado] = useState<string | null>("n1");
  const [zoom, setZoom] = useState(1);
  const [busqueda, setBusqueda] = useState("");
  const [busquedaApp, setBusquedaApp] = useState("");
  const [appsWindows, setAppsWindows] = useState<AppInstalada[]>([]);
  const [servidoresMcp, setServidoresMcp] = useState<ServidorMcpApi[]>([]);
  const [soltando, setSoltando] = useState(false);

  useEffect(() => {
    listarServidoresMcp()
      .then((srvs) => setServidoresMcp(srvs))
      .catch(() => undefined);
  }, []);
  const [fantasma, setFantasma] = useState<Fantasma | null>(null);
  const [visible, setVisible] = useState({ ancho: 0, alto: 0 });
  const [activoId, setActivoId] = useState<string | null>(null);
  const [ejecutando, setEjecutando] = useState(false);
  const [estadoPaso, setEstadoPaso] = useState("");
  const [tipoSiguienteNodo, setTipoSiguienteNodo] = useState<string>("abrir-url");
  const [menuMas, setMenuMas] = useState<MenuMas | null>(null);
  const [conectando, setConectando] = useState<ConexionEnCurso | null>(null);
  const [iman, setIman] = useState<ImanConexion | null>(null);
  const [recienUnidoId, setRecienUnidoId] = useState<string | null>(null);
  const imanRef = useRef<ImanConexion | null>(null);
  imanRef.current = iman;

  const lienzo = useRef<HTMLDivElement>(null);
  const arrastre = useRef<{ id: string; px: number; py: number; nx: number; ny: number } | null>(null);
  const limpiarArrastrePaleta = useRef<(() => void) | null>(null);
  const limpiarArrastreConexion = useRef<(() => void) | null>(null);
  const ignorarClicHasta = useRef(0);
  const flujoRef = useRef(flujo);
  flujoRef.current = flujo;

  useEffect(
    () => () => {
      limpiarArrastrePaleta.current?.();
      limpiarArrastreConexion.current?.();
    },
    [],
  );

  // Tecla Escape cancela menú "+" o modo conexión.
  useEffect(() => {
    const alTecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuMas(null);
        setConectando(null);
      }
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, []);

  useEffect(() => {
    const marco = lienzo.current;
    if (!marco) return;
    const medir = () => setVisible({ ancho: marco.clientWidth, alto: marco.clientHeight });
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(marco);
    return () => observador.disconnect();
  }, []);

  // Carga las aplicaciones reales de Windows (con íconos PNG) si estamos en Tauri.
  useEffect(() => {
    if (!enEscritorio) return;
    let vigente = true;
    listarAplicacionesWindows(false)
      .then((lista) => {
        if (vigente) setAppsWindows(lista);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [enEscritorio]);

  const catalogoApps = useMemo(() => {
    if (enEscritorio && appsWindows.length > 0) {
      return appsWindows.map((a) => ({
        id: a.id,
        nombre: a.nombre,
        inicial: (a.nombre.trim()[0] ?? "A").toUpperCase(),
        icono: a.icono,
      }));
    }
    return APLICACIONES_DETECTADAS.map((a) => ({
      id: a.id,
      nombre: a.nombreCompleto ?? a.nombre,
      inicial: a.inicial,
      icono: null as string | null,
    }));
  }, [enEscritorio, appsWindows]);

  const appsFiltradas = useMemo(() => {
    const q = busquedaApp.trim();
    if (!q) return catalogoApps;
    const b = normalizar(q);
    return catalogoApps.filter((a) => normalizar(a.nombre).includes(b));
  }, [catalogoApps, busquedaApp]);

  useCerrarAlExterior(anclaFlujos, menuFlujosAbierto, () => setMenuFlujosAbierto(false));

  const ajustarContador = (f: EstadoFlujo) => {
    const maxNum = f.nodos.reduce((m, n) => {
      const num = Number.parseInt(n.id.replace(/\D/g, ""), 10);
      return Number.isFinite(num) ? Math.max(m, num) : m;
    }, 100);
    contadorNodos = Math.max(contadorNodos, maxNum);
  };

  // Carga inicial: si viene de un flujo guardado o de un gesto concreto lo abre; si entras por el menú "Flujos",
  // restaura tu último borrador en caché o arranca limpio en blanco (sin pisarlo con otro flujo).
  useEffect(() => {
    let vigente = true;
    const aplicarInicial = (listaGestos: Gesto[]) => {
      if (estadoRuta?.flujoId) {
        const encontrado = obtenerFlujoGuardado(estadoRuta.flujoId);
        if (encontrado) {
          setFlujoGuardadoId(encontrado.id);
          setNombreFlujo(encontrado.nombre);
          setFlujo(encontrado.flujo);
          const dispCfg = encontrado.flujo.nodos.find((n) => n.plantilla === "gesto")?.config?.gestoId ?? "";
          setGestoId(dispCfg);
          ajustarContador(encontrado.flujo);
          setInicializado(true);
          return;
        }
      }

      if (estadoRuta?.gestoId) {
        const idObj = estadoRuta.gestoId;
        setGestoId(idObj);
        const g = listaGestos.find((x) => x.id === idObj);
        const v = comandosVoz.find((x) => x.id === idObj);
        const nombreDisp = v?.nombre ?? g?.nombre;
        const guardado = obtenerAccionEscritorio(idObj);
        if (guardado?.tipo === "flujo") {
          setFlujo(guardado.flujo);
          setNombreFlujo(guardado.nombre || (nombreDisp ? `Flujo · ${nombreDisp}` : "Nuevo flujo"));
          ajustarContador(guardado.flujo);
        } else if (nombreDisp) {
          setFlujo({
            nodos: [
              {
                id: "n1",
                plantilla: "gesto",
                tipo: v ? "Disparador · voz" : "Disparador · gesto",
                titulo: nombreDisp,
                x: 260,
                y: 40,
                config: { gestoId: idObj },
              },
            ],
            conexiones: [],
          });
          setNombreFlujo(`Flujo · ${nombreDisp}`);
        }
        setInicializado(true);
        return;
      }

      const borrador = leerBorradorFlujo();
      if (borrador) {
        setFlujoGuardadoId(borrador.flujoId);
        setNombreFlujo(borrador.nombre);
        setGestoId(borrador.gestoId);
        setFlujo(borrador.flujo);
        ajustarContador(borrador.flujo);
      } else {
        setFlujoGuardadoId(null);
        setNombreFlujo("Nuevo flujo");
        setGestoId("");
        setFlujo(FLUJO_BASE);
      }
      setInicializado(true);
    };

    listarGestos(usuarioActual())
      .then((lista) => {
        if (!vigente) return;
        setGestos(lista);
        aplicarInicial(lista);
      })
      .catch((e: unknown) => {
        if (!vigente) return;
        aplicarInicial([]);
        if (comandosVoz.length === 0) avisar(mensajePlayground(e, "No pudimos cargar tus gestos."));
      });
    return () => {
      vigente = false;
    };
  }, [avisar, estadoRuta?.gestoId, estadoRuta?.flujoId, comandosVoz]);

  // Guarda el borrador en caché automáticamente mientras editas.
  useEffect(() => {
    if (!inicializado) return;
    guardarBorradorFlujo({
      flujoId: flujoGuardadoId,
      nombre: nombreFlujo,
      gestoId,
      flujo,
    });
  }, [inicializado, flujoGuardadoId, nombreFlujo, gestoId, flujo]);

  const nuevoFlujoEnBlanco = () => {
    setFlujoGuardadoId(null);
    setGestoId("");
    setNombreFlujo("Nuevo flujo");
    setFlujo(FLUJO_BASE);
    setSeleccionado("n1");
    setMenuFlujosAbierto(false);
    limpiarBorradorFlujo();
    avisar("Lienzo limpio para crear un nuevo flujo.");
  };

  const abrirFlujoGuardado = (item: FlujoGuardado) => {
    setFlujoGuardadoId(item.id);
    setNombreFlujo(item.nombre);
    setFlujo(item.flujo);
    const dispCfg = item.flujo.nodos.find((n) => n.plantilla === "gesto")?.config?.gestoId ?? "";
    setGestoId(dispCfg);
    ajustarContador(item.flujo);
    setSeleccionado(item.flujo.nodos[0]?.id ?? null);
    setMenuFlujosAbierto(false);
    avisar(`Editando flujo «${item.nombre}».`);
  };

  const borrarDeBiblioteca = (item: FlujoGuardado) => {
    eliminarFlujoGuardado(item.id);
    setFlujosGuardados(listarFlujosGuardados());
    if (flujoGuardadoId === item.id) {
      setFlujoGuardadoId(null);
    }
    avisar(`Flujo «${item.nombre}» eliminado de Mis flujos.`);
  };

  const seleccionarGestoEnFlujo = (id: string) => {
    setGestoId(id);
    if (!id) {
      setFlujo((prev) => {
        const disp = prev.nodos.find((n) => n.plantilla === "gesto");
        return disp
          ? {
              ...prev,
              nodos: prev.nodos.map((n) =>
                n.id === disp.id
                  ? {
                      ...n,
                      tipo: "Disparador · opcional",
                      titulo: "Sin asignar (reutilizable)",
                      config: { ...n.config, gestoId: "" },
                    }
                  : n,
              ),
            }
          : prev;
      });
      return;
    }
    const v = comandosVoz.find((x) => x.id === id);
    const g = gestos.find((x) => x.id === id);
    const nombre = v?.nombre ?? g?.nombre;
    if (!nombre) return;
    setFlujo((prev) => {
      const disp = prev.nodos.find((n) => n.plantilla === "gesto");
      return disp
        ? {
            ...prev,
            nodos: prev.nodos.map((n) =>
              n.id === disp.id
                ? {
                    ...n,
                    tipo: v ? "Disparador · voz" : "Disparador · gesto",
                    titulo: nombre,
                    config: { ...n.config, gestoId: id },
                  }
                : n,
            ),
          }
        : prev;
    });
  };

  const yaTieneGesto = useMemo(() => flujo.nodos.some((n) => n.plantilla === "gesto"), [flujo.nodos]);
  const nodoSeleccionado = flujo.nodos.find((n) => n.id === seleccionado) ?? null;
  const plantillaSeleccionada = nodoSeleccionado ? plantillaDe(nodoSeleccionado.plantilla) : undefined;
  const comandoVozSeleccionado = comandosVoz.find((c) => c.id === gestoId) ?? null;
  const gestoSeleccionado = gestos.find((g) => g.id === gestoId) ?? null;
  const disparadorSeleccionado = comandoVozSeleccionado
    ? { id: comandoVozSeleccionado.id, nombre: comandoVozSeleccionado.nombre, esVoz: true }
    : gestoSeleccionado
      ? { id: gestoSeleccionado.id, nombre: gestoSeleccionado.nombre, esVoz: false }
      : null;

  const dimensiones = useMemo(() => {
    const base = dimensionesLienzo(flujo.nodos, visible, zoom);
    return {
      ancho: Math.max(base.ancho, 820),
      alto: Math.max(base.alto, 860),
    };
  }, [flujo.nodos, visible, zoom]);

  // Nodos normales sin salida (muestran 1 botón "+" debajo).
  const hojas = useMemo(
    () =>
      flujo.nodos.filter(
        (n) =>
          n.plantilla !== "condicion" &&
          !flujo.conexiones.some((c) => c.desde === n.id),
      ),
    [flujo],
  );

  // Ramas faltantes de cada Condición ("Sí" a la izquierda y "No" a la derecha, cada una con su botón "+").
  const ramasCondicionPendientes = useMemo(() => {
    const lista: {
      nodo: NodoFlujo;
      etiqueta: "Sí" | "No";
      sx: number;
      sy: number;
      ex: number;
      ey: number;
      medioX: number;
      medioY: number;
    }[] = [];
    for (const n of flujo.nodos) {
      if (n.plantilla !== "condicion") continue;
      const tieneSi = flujo.conexiones.some((c) => c.desde === n.id && c.etiqueta === "Sí");
      const tieneNo = flujo.conexiones.some((c) => c.desde === n.id && c.etiqueta === "No");
      const cx = n.x + ANCHO_NODO / 2;
      const sy = n.y + ALTO_NODO;
      const ey = sy + 64;
      if (!tieneSi) {
        const sx = n.x + ANCHO_NODO * 0.28;
        const ex = Math.max(24, cx - 96);
        lista.push({ nodo: n, etiqueta: "Sí", sx, sy, ex, ey, medioX: (sx + ex) / 2 - 10, medioY: (sy + ey) / 2 });
      }
      if (!tieneNo) {
        const sx = n.x + ANCHO_NODO * 0.72;
        const ex = cx + 96;
        lista.push({ nodo: n, etiqueta: "No", sx, sy, ex, ey, medioX: (sx + ex) / 2 + 10, medioY: (sy + ey) / 2 });
      }
    }
    return lista;
  }, [flujo]);

  const plantillasVisibles = useMemo(() => {
    const buscado = normalizar(busqueda);
    return PLANTILLAS_NODO.filter((p) => !buscado || normalizar(p.nombre).includes(buscado));
  }, [busqueda]);

  const anadirDesdePlantilla = (
    plantilla: PlantillaNodo,
    opciones?: { posicion?: { x: number; y: number }; desdeId?: string; etiqueta?: "Sí" | "No" },
  ) => {
    if (plantilla.id === "gesto" && yaTieneGesto) {
      avisar("Solo puede haber un gesto disparador por flujo.");
      return;
    }
    contadorNodos += 1;
    const id = `n${contadorNodos}`;
    const origenId = opciones?.desdeId ?? (opciones?.posicion ? undefined : (seleccionado ?? undefined));
    const nodoOrigen = origenId ? flujo.nodos.find((n) => n.id === origenId) : undefined;

    let etiqueta = opciones?.etiqueta;
    if (!etiqueta && nodoOrigen?.plantilla === "condicion") {
      const yaTieneSi = flujo.conexiones.some((c) => c.desde === nodoOrigen.id && c.etiqueta === "Sí");
      etiqueta = yaTieneSi ? "No" : "Sí";
    }

    let posicion = opciones?.posicion;
    if (!posicion && nodoOrigen) {
      const offsetX = etiqueta === "Sí" ? -140 : etiqueta === "No" ? 140 : 0;
      posicion = { x: Math.max(20, nodoOrigen.x + offsetX), y: nodoOrigen.y + 112 };
    }

    const inicial = configInicialPara(plantilla.id);
    setFlujo((previo) => {
      const conNodo = agregarNodo(previo, plantilla, id, { posicion, desdeId: origenId, etiqueta });
      return actualizarNodo(conNodo, id, inicial);
    });
    setSeleccionado(id);
    setMenuMas(null);
  };

  // ------------------------------------------------------------ coordenadas del lienzo desde cliente
  const clienteALienzo = (clienteX: number, clienteY: number): { x: number; y: number } | null => {
    const marco = lienzo.current;
    if (!marco) return null;
    const caja = marco.getBoundingClientRect();
    return {
      x: (clienteX - caja.left + marco.scrollLeft) / zoom,
      y: (clienteY - caja.top + marco.scrollTop) / zoom,
    };
  };

  // ------------------------------------------------------------ unir dos nodos (arrastre o clic desde puerto inferior)
  const completarConexion = (desdeId: string, haciaId: string, etiqueta?: "Sí" | "No") => {
    if (desdeId === haciaId) {
      setConectando(null);
      return;
    }
    const destino = flujoRef.current.nodos.find((n) => n.id === haciaId);
    if (!destino || destino.plantilla === "gesto") {
      avisar("No se puede conectar una flecha hacia el disparador Gesto.");
      setConectando(null);
      return;
    }
    setFlujo((prev) => conectarNodos(prev, desdeId, haciaId, etiqueta));
    setConectando(null);
    avisar(etiqueta ? `Conectado por rama «${etiqueta}» a «${destino.titulo}»` : `Nodos unidos hacia «${destino.titulo}»`);
  };

  const iniciarConexionDesdePuerto = (
    e: PointerEvent<HTMLButtonElement>,
    nodo: NodoFlujo,
    etiqueta?: "Sí" | "No",
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    setMenuMas(null);
    limpiarArrastreConexion.current?.();

    const salida = puntoSalidaDeNodo(nodo, etiqueta);
    const startX = e.clientX;
    const startY = e.clientY;
    let arrastrado = false;

    setConectando({
      desdeId: nodo.id,
      etiqueta,
      origenX: salida.x,
      origenY: salida.y,
      cursorX: salida.x,
      cursorY: salida.y + 30,
      arrastrando: false,
    });

    const alMoverVentana = (ev: globalThis.PointerEvent) => {
      if (!arrastrado && superaUmbralArrastre(startX, startY, ev.clientX, ev.clientY)) {
        arrastrado = true;
      }
      const pt = clienteALienzo(ev.clientX, ev.clientY);
      if (!pt) return;
      setConectando((actual) =>
        actual ? { ...actual, cursorX: pt.x, cursorY: pt.y, arrastrando: arrastrado } : null,
      );
    };

    const alSoltarVentana = (ev: globalThis.PointerEvent) => {
      window.removeEventListener("pointermove", alMoverVentana);
      window.removeEventListener("pointerup", alSoltarVentana);
      window.removeEventListener("pointercancel", alCancelar);
      limpiarArrastreConexion.current = null;

      if (!arrastrado) {
        // Modo clic-a-clic: queda activo esperando clic en el nodo destino.
        return;
      }

      const pt = clienteALienzo(ev.clientX, ev.clientY);
      if (pt) {
        const destino = flujoRef.current.nodos.find(
          (n) =>
            n.id !== nodo.id &&
            n.plantilla !== "gesto" &&
            pt.x >= n.x - 16 &&
            pt.x <= n.x + ANCHO_NODO + 16 &&
            pt.y >= n.y - 16 &&
            pt.y <= n.y + ALTO_NODO + 16,
        );
        if (destino) {
          completarConexion(nodo.id, destino.id, etiqueta);
          return;
        }
      }
      setConectando(null);
    };

    const alCancelar = () => {
      window.removeEventListener("pointermove", alMoverVentana);
      window.removeEventListener("pointerup", alSoltarVentana);
      window.removeEventListener("pointercancel", alCancelar);
      limpiarArrastreConexion.current = null;
      setConectando(null);
    };

    window.addEventListener("pointermove", alMoverVentana);
    window.addEventListener("pointerup", alSoltarVentana);
    window.addEventListener("pointercancel", alCancelar);
    limpiarArrastreConexion.current = alCancelar;
  };

  // En modo clic-a-clic, sigue el puntero sobre el lienzo para mostrar la línea guía.
  const alMoverEnLienzo = (e: PointerEvent<HTMLDivElement>) => {
    if (!conectando || conectando.arrastrando) return;
    const pt = clienteALienzo(e.clientX, e.clientY);
    if (!pt) return;
    setConectando((actual) => (actual ? { ...actual, cursorX: pt.x, cursorY: pt.y } : null));
  };

  // ------------------------------------------------------------ arrastrar nodos dentro del lienzo (con imán al "+" de otra caja)
  const marcarRecienUnido = (nodoId: string) => {
    setRecienUnidoId(nodoId);
    window.setTimeout(() => {
      setRecienUnidoId((actual) => (actual === nodoId ? null : actual));
    }, 550);
  };

  const alPresionarNodo = (e: PointerEvent<HTMLDivElement>, nodo: NodoFlujo) => {
    if (conectando) {
      e.stopPropagation();
      completarConexion(conectando.desdeId, nodo.id, conectando.etiqueta);
      return;
    }
    setMenuMas(null);
    setIman(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    arrastre.current = { id: nodo.id, px: e.clientX, py: e.clientY, nx: nodo.x, ny: nodo.y };
    setSeleccionado(nodo.id);
  };
  const alMoverNodo = (e: PointerEvent<HTMLDivElement>) => {
    const a = arrastre.current;
    if (!a) return;
    const x = a.nx + (e.clientX - a.px) / zoom;
    const y = a.ny + (e.clientY - a.py) / zoom;
    setFlujo((previo) => moverNodo(previo, a.id, x, y));

    // Si la caja no es el disparador, comprueba si su entrada superior se acercó al "+" de otra caja.
    const nodoMovido = flujoRef.current.nodos.find((n) => n.id === a.id);
    if (nodoMovido && nodoMovido.plantilla !== "gesto") {
      const topX = Math.max(0, Math.round(x)) + ANCHO_NODO / 2;
      const topY = Math.max(0, Math.round(y));
      setIman(buscarImanCercano(flujoRef.current, topX, topY, a.id));
    } else {
      setIman(null);
    }
  };
  const alSoltarNodo = () => {
    const a = arrastre.current;
    arrastre.current = null;
    const candidato = imanRef.current;
    setIman(null);
    if (!a || !candidato || candidato.haciaId !== a.id) return;

    const destinoX = Math.max(20, Math.round(candidato.targetX - ANCHO_NODO / 2));
    const destinoY = Math.round(candidato.targetY + 8);
    setFlujo((prev) => {
      const movido = moverNodo(prev, a.id, destinoX, destinoY);
      return conectarNodos(movido, candidato.desdeId, a.id, candidato.etiqueta);
    });
    marcarRecienUnido(a.id);
    const origen = flujoRef.current.nodos.find((n) => n.id === candidato.desdeId);
    avisar(
      candidato.etiqueta
        ? `Unido por rama «${candidato.etiqueta}» a «${origen?.titulo ?? "nodo"}»`
        : `Unido a «${origen?.titulo ?? "nodo"}»`,
    );
  };

  // ------------------------------------------------------------ arrastrar desde la paleta
  const sobreElLienzo = (x: number, y: number): boolean => {
    const marco = lienzo.current;
    if (!marco) return false;
    const caja = marco.getBoundingClientRect();
    return x >= caja.left && x <= caja.right && y >= caja.top && y <= caja.bottom;
  };

  const alPresionarPlantilla = (e: PointerEvent<HTMLButtonElement>, plantilla: PlantillaNodo) => {
    if (e.button !== 0) return;
    if (plantilla.id === "gesto" && yaTieneGesto) return;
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
      const dentro = sobreElLienzo(ev.clientX, ev.clientY);
      setSoltando(dentro);
      const marco = lienzo.current;
      if (dentro && marco && plantilla.id !== "gesto") {
        const pos = posicionEnLienzo(
          ev.clientX,
          ev.clientY,
          marco.getBoundingClientRect(),
          { x: marco.scrollLeft, y: marco.scrollTop },
          zoom,
        );
        setIman(buscarImanCercano(flujoRef.current, pos.x + ANCHO_NODO / 2, pos.y, null));
      } else {
        setIman(null);
      }
    };
    const terminar = (ev: globalThis.PointerEvent | null) => {
      window.removeEventListener("pointermove", alMoverVentana);
      window.removeEventListener("pointerup", alSoltarVentana);
      window.removeEventListener("pointercancel", alCancelarVentana);
      document.body.style.userSelect = estiloAnterior;
      limpiarArrastrePaleta.current = null;
      const candidato = imanRef.current;
      setIman(null);
      setFantasma(null);
      setSoltando(false);
      if (!estado.activo) return;
      ignorarClicHasta.current = performance.now() + IGNORAR_CLIC_MS;
      const marco = lienzo.current;
      if (ev && marco && sobreElLienzo(ev.clientX, ev.clientY)) {
        if (candidato && plantilla.id !== "gesto") {
          const destinoPos = {
            x: Math.max(20, Math.round(candidato.targetX - ANCHO_NODO / 2)),
            y: Math.round(candidato.targetY + 8),
          };
          anadirDesdePlantilla(plantilla, {
            posicion: destinoPos,
            desdeId: candidato.desdeId,
            etiqueta: candidato.etiqueta,
          });
          marcarRecienUnido(`n${contadorNodos}`);
          return;
        }
        const posicion = posicionEnLienzo(
          ev.clientX,
          ev.clientY,
          marco.getBoundingClientRect(),
          { x: marco.scrollLeft, y: marco.scrollTop },
          zoom,
        );
        // Al soltar desde la paleta lejos de un "+", queda libre para unirlo después.
        anadirDesdePlantilla(plantilla, { posicion, desdeId: undefined });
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
    if (performance.now() < ignorarClicHasta.current) return;
    anadirDesdePlantilla(plantilla);
  };

  // ------------------------------------------------------------ ejecución real ("Probar")
  const probar = async () => {
    if (ejecutando) return;
    const accionesReales = flujo.nodos.filter((n) => n.plantilla !== "gesto");
    if (accionesReales.length === 0) {
      avisar("Agrega al menos un nodo de acción conectado al gesto para probar.");
      return;
    }
    setEjecutando(true);
    setEstadoPaso("Iniciando flujo…");
    try {
      const adaptador = crearAdaptadorReal(avisar);
      const res = await ejecutarFlujo(flujo, adaptador, (nodoId, detalle) => {
        setActivoId(nodoId);
        setEstadoPaso(detalle);
      });
      avisar(`Flujo ejecutado (${res.pasosEjecutados} nodos): ${res.mensajes.at(-1) ?? "listo"}`);
    } catch (e) {
      avisar(e instanceof Error ? e.message : "Error al ejecutar el flujo.");
    } finally {
      setActivoId(null);
      setEjecutando(false);
      setEstadoPaso("");
    }
  };

  // ------------------------------------------------------------ guardar flujo (en biblioteca reutilizable y opcionalmente asociado al disparador)
  const guardar = async () => {
    const nodosAccion = flujo.nodos.filter((n) => n.plantilla !== "gesto");
    if (nodosAccion.length === 0) {
      avisar("Agrega al menos un nodo de acción al flujo antes de guardar.");
      return;
    }
    setGuardando(true);
    try {
      const tituloFinal =
        nombreFlujo.trim() ||
        (disparadorSeleccionado ? `Flujo · ${disparadorSeleccionado.nombre}` : "Flujo sin nombre");

      const guardadoBib = guardarFlujoGuardado({
        id: flujoGuardadoId,
        nombre: tituloFinal,
        flujo,
      });
      setFlujoGuardadoId(guardadoBib.id);
      setFlujosGuardados(listarFlujosGuardados());

      if (disparadorSeleccionado) {
        guardarAccionEscritorio(disparadorSeleccionado.id, {
          tipo: "flujo",
          nombre: tituloFinal,
          flujo,
        });

        if (!disparadorSeleccionado.esVoz && !esComandoVozId(disparadorSeleccionado.id)) {
          const entradas = nodosAccion.map((n) => ({
            clave: n.plantilla,
            valor:
              n.plantilla === "abrir-url"
                ? (normalizarUrl(n.config?.url ?? "") ?? "")
                : (n.config?.texto ?? (n.titulo === "Sin configurar" ? "" : n.titulo)),
          }));
          const { accion } = armarPipeline(entradas, tituloFinal);
          if (accion) {
            await asociarAccion(disparadorSeleccionado.id, accion, usuarioActual()).catch(() => undefined);
          }
        }
        avisar(`Flujo «${tituloFinal}» guardado y asociado a «${disparadorSeleccionado.nombre}».`);
      } else {
        avisar(`Flujo «${tituloFinal}» guardado en Mis flujos (puedes asignarlo en Atajos).`);
      }
      limpiarBorradorFlujo();
      navegar("/atajos");
    } catch (e) {
      avisar(mensajePlayground(e, "No se pudo guardar el flujo."));
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = () => {
    if (!nodoSeleccionado || nodoSeleccionado.plantilla === "gesto") return;
    setFlujo((previo) => eliminarNodo(previo, nodoSeleccionado.id));
    setSeleccionado(null);
  };

  const actualizarSeleccionado = (cambios: { titulo?: string; config?: ConfigNodoFlujo }) => {
    if (!nodoSeleccionado) return;
    setFlujo((prev) => actualizarNodo(prev, nodoSeleccionado.id, cambios));
  };

  const abrirMenuMas = (desdeId: string, x: number, y: number, etiqueta?: "Sí" | "No") => {
    setConectando(null);
    setMenuMas((actual) =>
      actual && actual.desdeId === desdeId && actual.etiqueta === etiqueta ? null : { desdeId, etiqueta, x, y },
    );
  };

  const otrosNodosConectables = useMemo(() => {
    if (!nodoSeleccionado) return [];
    return flujo.nodos.filter((n) => n.id !== nodoSeleccionado.id && n.plantilla !== "gesto");
  }, [flujo.nodos, nodoSeleccionado]);

  const conexionesDeSeleccionado = useMemo(() => {
    if (!nodoSeleccionado) return [];
    return flujo.conexiones.filter((c) => c.desde === nodoSeleccionado.id);
  }, [flujo.conexiones, nodoSeleccionado]);

  const renderSelectorApps = (
    valorActual: string | undefined,
    alElegir: (app: { id: string; nombre: string; icono: string | null }) => void,
  ) => (
    <div className={estilos.selectorApps}>
      <label className={estilos.buscarNodo}>
        <Icon nombre="buscar" tamano={14} />
        <input
          className={estilos.buscarNodoEntrada}
          type="search"
          placeholder={`Buscar app (${catalogoApps.length})…`}
          value={busquedaApp}
          onChange={(e) => setBusquedaApp(e.target.value)}
        />
      </label>
      <div className={estilos.listaApps}>
        {appsFiltradas.map((a) => {
          const activa = valorActual === a.id;
          return (
            <button
              key={a.id}
              type="button"
              title={a.nombre}
              className={[estilos.appItem, activa ? estilos.appItemActiva : ""].join(" ")}
              onClick={() => alElegir(a)}
            >
              {a.icono ? (
                <img src={a.icono} alt="" className={estilos.appIcono} loading="lazy" />
              ) : (
                <span className={estilos.appInicial}>{a.inicial}</span>
              )}
              <span className={estilos.appNombre}>{a.nombre}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className={estilos.pagina}>
      <header className={estilos.barra}>
        <div className={estilos.titulo}>
          <Link to="/atajos" className={["rotulo", estilos.volver].join(" ")}>
            <Icon nombre="flechaIzq" tamano={14} />
            Atajos
          </Link>
          <input
            className={estilos.nombreEntrada}
            value={nombreFlujo}
            onChange={(e) => setNombreFlujo(e.target.value)}
            aria-label="Nombre del flujo"
            placeholder="Nombre del flujo"
          />
        </div>

        {conectando ? (
          <div className={estilos.avisoConectar}>
            <span>
              Haz clic en el nodo destino para unir
              {conectando.etiqueta ? ` la rama «${conectando.etiqueta}»` : ""} (Esc para cancelar)
            </span>
            <button type="button" className={estilos.cancelarConectar} onClick={() => setConectando(null)}>
              Cancelar
            </button>
          </div>
        ) : estadoPaso ? (
          <span className={estilos.estadoEjecucion}>{estadoPaso}</span>
        ) : null}

        <div className={estilos.espacio} />
        <div className={estilos.acciones}>
          <div className={estilos.menuFlujosAncla} ref={anclaFlujos}>
            <Boton
              variante="contorno"
              compacto
              icono="flujos"
              onClick={() => {
                setFlujosGuardados(listarFlujosGuardados());
                setMenuFlujosAbierto((v) => !v);
              }}
            >
              Mis flujos ({flujosGuardados.length})
            </Boton>
            {menuFlujosAbierto ? (
              <div className={estilos.menuFlujos} role="menu">
                <div className={estilos.menuFlujosCabecera}>
                  <span className="rotulo">Biblioteca de flujos</span>
                  <button type="button" className={estilos.enBlancoPeq} onClick={nuevoFlujoEnBlanco}>
                    + En blanco
                  </button>
                </div>
                {flujosGuardados.length === 0 ? (
                  <p className={estilos.menuFlujosVacio}>
                    Aún no has guardado flujos. Arma uno aquí y guárdalo para reusarlo en cualquier gesto o voz.
                  </p>
                ) : (
                  flujosGuardados.map((item) => {
                    const pasos = item.flujo.nodos.filter((n) => n.plantilla !== "gesto").length;
                    const activo = flujoGuardadoId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={[estilos.flujoGuardadoFila, activo ? estilos.flujoGuardadoActivo : ""].join(" ")}
                      >
                        <button
                          type="button"
                          className={estilos.flujoGuardadoBtn}
                          onClick={() => abrirFlujoGuardado(item)}
                        >
                          <span className={estilos.flujoGuardadoNombre}>{item.nombre}</span>
                          <span className={estilos.flujoGuardadoMeta}>
                            {pasos} {pasos === 1 ? "paso" : "pasos"}
                          </span>
                        </button>
                        <button
                          type="button"
                          className={estilos.flujoGuardadoBorrar}
                          title="Eliminar flujo guardado"
                          aria-label={`Eliminar flujo ${item.nombre}`}
                          onClick={() => borrarDeBiblioteca(item)}
                        >
                          <Icon nombre="cerrar" tamano={13} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            ) : null}
          </div>
          <Boton variante="contorno" compacto onClick={nuevoFlujoEnBlanco}>
            Nuevo
          </Boton>
          <Boton variante="contorno" compacto icono="reproducir" disabled={ejecutando} onClick={() => void probar()}>
            {ejecutando ? "Ejecutando…" : "Probar"}
          </Boton>
          <Boton variante="claro" compacto disabled={guardando} onClick={() => void guardar()}>
            {guardando ? "Guardando…" : "Guardar"}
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
                {items.map((p) => {
                  const bloqueado = p.id === "gesto" && yaTieneGesto;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={bloqueado}
                      title={bloqueado ? "Solo puede existir un nodo de Gesto por flujo" : undefined}
                      className={[estilos.plantilla, bloqueado ? estilos.plantillaBloqueada : ""].join(" ")}
                      onPointerDown={(e) => alPresionarPlantilla(e, p)}
                      onClick={() => alHacerClicPlantilla(p)}
                      aria-label={`Agregar nodo: ${p.nombre}`}
                    >
                      <Icon nombre={p.icono} tamano={16} />
                      <span className={estilos.plantillaNombre}>{p.nombre}</span>
                      {bloqueado ? (
                        <span className={estilos.enUso}>1 máx</span>
                      ) : (
                        <Icon nombre="mas" tamano={14} className={estilos.plantillaMas} />
                      )}
                    </button>
                  );
                })}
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
            onPointerMove={alMoverEnLienzo}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.fondo) {
                setSeleccionado(null);
                setMenuMas(null);
                setConectando(null);
              }
            }}
          >
            <div className={estilos.escala} data-fondo="true" style={{ width: dimensiones.ancho * zoom, height: dimensiones.alto * zoom }}>
              <div
                className={estilos.contenido}
                data-fondo="true"
                style={{ width: dimensiones.ancho, height: dimensiones.alto, transform: `scale(${zoom})` }}
              >
                <svg className={estilos.conexiones} width={dimensiones.ancho} height={dimensiones.alto} aria-hidden="true">
                  {/* Conexiones reales */}
                  {flujo.conexiones.map((c) => {
                    const desde = flujo.nodos.find((n) => n.id === c.desde);
                    const hacia = flujo.nodos.find((n) => n.id === c.hacia);
                    if (!desde || !hacia) return null;
                    const salida = puntoSalidaDeNodo(desde, c.etiqueta);
                    const ex = hacia.x + ANCHO_NODO / 2;
                    const ey = hacia.y;
                    const d = curvaBezier(salida.x, salida.y, ex, ey);
                    const encendida = activoId === c.hacia || recienUnidoId === c.hacia;
                    const color = encendida
                      ? "#d4ff3a"
                      : c.etiqueta === "Sí"
                        ? "#84cc16"
                        : c.etiqueta === "No"
                          ? "#ef4444"
                          : "#52525b";
                    return (
                      <path
                        key={`${c.desde}-${c.hacia}-${c.etiqueta ?? ""}`}
                        d={d}
                        fill="none"
                        stroke={color}
                        strokeWidth={encendida ? 3 : 2}
                        strokeLinecap="round"
                        className={recienUnidoId === c.hacia ? estilos.lineaRecienUnida : undefined}
                      />
                    );
                  })}

                  {/* Guías punteadas de hojas normales */}
                  {hojas.map((h) => {
                    const imantada = iman?.desdeId === h.id && !iman.etiqueta;
                    return (
                      <path
                        key={`hoja-${h.id}`}
                        d={`M ${h.x + ANCHO_NODO / 2} ${h.y + ALTO_NODO} V ${h.y + ALTO_NODO + 36}`}
                        stroke={imantada ? "rgba(215, 255, 63, 0.25)" : "#3f3f46"}
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        fill="none"
                      />
                    );
                  })}

                  {/* Guías punteadas de las dos ramas Sí / No pendientes en cada Condición */}
                  {ramasCondicionPendientes.map((r) => (
                    <path
                      key={`stub-${r.nodo.id}-${r.etiqueta}`}
                      d={curvaBezier(r.sx, r.sy, r.ex, r.ey)}
                      stroke={r.etiqueta === "Sí" ? "rgba(212, 255, 58, 0.55)" : "rgba(239, 68, 68, 0.55)"}
                      strokeWidth={2}
                      strokeDasharray="5 5"
                      fill="none"
                    />
                  ))}

                  {/* Animación de unión magnética al acercar una caja al "+" de otra */}
                  {iman ? (
                    <g>
                      <path
                        d={curvaBezier(iman.sx, iman.sy, iman.ex, iman.ey)}
                        stroke={iman.etiqueta === "No" ? "rgba(239, 68, 68, 0.28)" : "rgba(215, 255, 63, 0.28)"}
                        strokeWidth={8}
                        strokeLinecap="round"
                        fill="none"
                      />
                      <path
                        d={curvaBezier(iman.sx, iman.sy, iman.ex, iman.ey)}
                        stroke={iman.etiqueta === "No" ? "#f87171" : "#d7ff3f"}
                        strokeWidth={2.8}
                        strokeDasharray="8 6"
                        strokeLinecap="round"
                        fill="none"
                        className={estilos.lineaIman}
                      />
                      <circle
                        cx={iman.ex}
                        cy={iman.ey}
                        r={5}
                        fill={iman.etiqueta === "No" ? "#f87171" : "#d7ff3f"}
                      />
                    </g>
                  ) : null}

                  {/* Línea viva mientras se conecta un nodo con otro */}
                  {conectando ? (
                    <path
                      d={curvaBezier(conectando.origenX, conectando.origenY, conectando.cursorX, conectando.cursorY)}
                      stroke="#d4ff3a"
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                      fill="none"
                    />
                  ) : null}
                </svg>

                {/* Etiquetas Sí/No y botón rápido de desconexión sobre conexiones existentes */}
                {flujo.conexiones.map((c) => {
                  const desde = flujo.nodos.find((n) => n.id === c.desde);
                  const hacia = flujo.nodos.find((n) => n.id === c.hacia);
                  if (!desde || !hacia) return null;
                  const salida = puntoSalidaDeNodo(desde, c.etiqueta);
                  const { medio } = rutaConexion(desde, hacia);
                  const mx = (salida.x + (hacia.x + ANCHO_NODO / 2)) / 2;
                  const my = medio.y;
                  const mostrarQuitar = seleccionado === c.desde || seleccionado === c.hacia;
                  return (
                    <div key={`etq-${c.desde}-${c.hacia}-${c.etiqueta ?? ""}`} className={estilos.centroConexion} style={{ left: mx, top: my }}>
                      {c.etiqueta ? (
                        <span className={[estilos.etiquetaRama, c.etiqueta === "Sí" ? estilos.etiquetaSi : estilos.etiquetaNo].join(" ")}>
                          {c.etiqueta}
                        </span>
                      ) : null}
                      {mostrarQuitar ? (
                        <button
                          type="button"
                          className={estilos.quitarConexion}
                          title="Desconectar estos nodos"
                          aria-label="Desconectar nodos"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFlujo((prev) => desconectarNodos(prev, c.desde, c.hacia));
                          }}
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  );
                })}

                {/* Etiquetas Sí / No sobre las ramas pendientes de cada Condición */}
                {ramasCondicionPendientes.map((r) => (
                  <span
                    key={`etq-pend-${r.nodo.id}-${r.etiqueta}`}
                    className={[estilos.etiquetaRamaFija, r.etiqueta === "Sí" ? estilos.etiquetaSi : estilos.etiquetaNo].join(" ")}
                    style={{ left: r.medioX, top: r.medioY }}
                  >
                    {r.etiqueta}
                  </span>
                ))}

                {/* Nodos */}
                {flujo.nodos.map((n) => {
                  const plantilla = plantillaDe(n.plantilla);
                  const esDisparador = n.plantilla === "gesto";
                  const esCondicion = n.plantilla === "condicion";
                  const iconoApp = n.config?.iconoApp;
                  const esDestinoValido = conectando !== null && conectando.desdeId !== n.id && !esDisparador;
                  const estaImantado = iman?.haciaId === n.id;
                  const fueRecienUnido = recienUnidoId === n.id;
                  const clases = [
                    estilos.nodo,
                    esDisparador ? estilos.nodoDisparador : "",
                    n.id === seleccionado ? estilos.nodoSeleccionado : "",
                    n.id === activoId ? estilos.nodoActivo : "",
                    esDestinoValido ? estilos.nodoDestino : "",
                    estaImantado ? estilos.nodoImantado : "",
                    fueRecienUnido ? estilos.nodoRecienUnido : "",
                  ].join(" ");
                  return (
                    <div
                      key={n.id}
                      className={clases}
                      style={{ left: n.x, top: n.y }}
                      onPointerDown={(e) => alPresionarNodo(e, n)}
                      onPointerMove={alMoverNodo}
                      onPointerUp={alSoltarNodo}
                      onPointerCancel={alSoltarNodo}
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
                      {estaImantado ? (
                        <span className={estilos.insigniaIman}>
                          Soltar para unir{iman?.etiqueta ? ` · ${iman.etiqueta}` : ""}
                        </span>
                      ) : null}
                      {!esDisparador ? (
                        <span
                          className={[
                            estilos.puerto,
                            estilos.puertoArriba,
                            esDestinoValido || estaImantado ? estilos.puertoDestino : "",
                          ].join(" ")}
                          title="Entrada del nodo"
                        />
                      ) : null}
                      <span className={estilos.nodoIcono}>
                        {iconoApp ? (
                          <img src={iconoApp} alt="" className={estilos.nodoIconoImg} />
                        ) : (
                          <Icon
                            nombre={esDisparador && n.tipo.includes("voz") ? "volumen" : (plantilla?.icono ?? "rayo")}
                            tamano={18}
                          />
                        )}
                      </span>
                      <span className={estilos.nodoTextos}>
                        <span className={estilos.nodoTipo}>{n.tipo}</span>
                        <span className={estilos.nodoTitulo}>{n.titulo}</span>
                      </span>

                      {/* Puertos inferiores interactivos para arrastrar o hacer clic y unir nodos sueltos */}
                      {esCondicion ? (
                        <>
                          <button
                            type="button"
                            className={[estilos.puertoSalida, estilos.puertoSi].join(" ")}
                            title="Arrastra o haz clic para unir la rama «Sí» a otro nodo"
                            aria-label="Conectar rama Sí"
                            onPointerDown={(e) => iniciarConexionDesdePuerto(e, n, "Sí")}
                          />
                          <button
                            type="button"
                            className={[estilos.puertoSalida, estilos.puertoNo].join(" ")}
                            title="Arrastra o haz clic para unir la rama «No» a otro nodo"
                            aria-label="Conectar rama No"
                            onPointerDown={(e) => iniciarConexionDesdePuerto(e, n, "No")}
                          />
                        </>
                      ) : (
                        <button
                          type="button"
                          className={[estilos.puertoSalida, estilos.puertoCentro].join(" ")}
                          title="Arrastra o haz clic para unir este nodo con otro"
                          aria-label={`Conectar salida de ${n.titulo}`}
                          onPointerDown={(e) => iniciarConexionDesdePuerto(e, n)}
                        />
                      )}
                    </div>
                  );
                })}

                {/* Botones "+" de hojas normales (abren menú de selección de nodo y sirven de imán al arrastrar cajas) */}
                {hojas.map((h) => {
                  const x = h.x + ANCHO_NODO / 2 - 14;
                  const y = h.y + ALTO_NODO + 36;
                  const abierto = menuMas?.desdeId === h.id && !menuMas.etiqueta;
                  const imantado = iman?.desdeId === h.id && !iman.etiqueta;
                  return (
                    <button
                      key={`mas-${h.id}`}
                      type="button"
                      className={[
                        estilos.anadirNodo,
                        abierto ? estilos.anadirNodoActivo : "",
                        imantado ? estilos.anadirNodoIman : "",
                      ].join(" ")}
                      style={{ left: x, top: y }}
                      title={`Elegir qué nodo añadir después de ${h.titulo}`}
                      aria-label={`Elegir nodo para añadir después de ${h.titulo}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        abrirMenuMas(h.id, x + 14, y + 34);
                      }}
                    >
                      +
                    </button>
                  );
                })}

                {/* Botones "+" de las dos ramas Sí y No de cada Condición */}
                {ramasCondicionPendientes.map((r) => {
                  const x = r.ex - 14;
                  const y = r.ey;
                  const abierto = menuMas?.desdeId === r.nodo.id && menuMas.etiqueta === r.etiqueta;
                  const imantado = iman?.desdeId === r.nodo.id && iman.etiqueta === r.etiqueta;
                  return (
                    <button
                      key={`mas-cond-${r.nodo.id}-${r.etiqueta}`}
                      type="button"
                      className={[
                        estilos.anadirNodo,
                        r.etiqueta === "Sí" ? estilos.anadirNodoSi : estilos.anadirNodoNo,
                        abierto ? estilos.anadirNodoActivo : "",
                        imantado ? estilos.anadirNodoIman : "",
                      ].join(" ")}
                      style={{ left: x, top: y }}
                      title={`Elegir nodo para la rama «${r.etiqueta}»`}
                      aria-label={`Añadir nodo en rama ${r.etiqueta}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        abrirMenuMas(r.nodo.id, r.ex, r.ey + 34, r.etiqueta);
                      }}
                    >
                      +
                    </button>
                  );
                })}

                {/* Menú flotante al pulsar cualquier botón "+" */}
                {menuMas ? (
                  <div
                    className={estilos.menuMas}
                    style={{
                      left: Math.max(12, Math.min(dimensiones.ancho - 248, menuMas.x - 118)),
                      top: Math.max(12, Math.min(dimensiones.alto - 320, menuMas.y)),
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <div className={estilos.menuMasCabecera}>
                      <span>{menuMas.etiqueta ? `Añadir en rama «${menuMas.etiqueta}»` : "Elige el tipo de nodo"}</span>
                      <button type="button" className={estilos.menuMasCerrar} onClick={() => setMenuMas(null)}>
                        ×
                      </button>
                    </div>
                    <div className={estilos.menuMasLista}>
                      {ACCIONES_RAMA.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className={estilos.menuMasOpcion}
                          onClick={() =>
                            anadirDesdePlantilla(p, {
                              desdeId: menuMas.desdeId,
                              etiqueta: menuMas.etiqueta,
                            })
                          }
                        >
                          <Icon nombre={p.icono} tamano={15} />
                          <span>{p.nombre}</span>
                        </button>
                      ))}
                    </div>
                    {flujo.nodos.length > 2 ? (
                      <button
                        type="button"
                        className={estilos.menuMasUnir}
                        onClick={() => {
                          const origen = flujo.nodos.find((n) => n.id === menuMas.desdeId);
                          if (!origen) return;
                          const sal = puntoSalidaDeNodo(origen, menuMas.etiqueta);
                          setMenuMas(null);
                          setConectando({
                            desdeId: origen.id,
                            etiqueta: menuMas.etiqueta,
                            origenX: sal.x,
                            origenY: sal.y,
                            cursorX: sal.x,
                            cursorY: sal.y + 40,
                            arrastrando: false,
                          });
                        }}
                      >
                        Unir a una caja ya existente…
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className={estilos.pie}>
            <div className={estilos.zoom} role="group" aria-label="Zoom del lienzo">
              <button
                type="button"
                className={estilos.zoomBoton}
                disabled={zoom <= ZOOM_MIN}
                onClick={() => setZoom((z) => Math.max(ZOOM_MIN, Math.round((z - 0.1) * 10) / 10))}
                aria-label="Alejar"
              >
                <Icon nombre="menos" tamano={16} />
              </button>
              <span className={estilos.zoomValor}>{Math.round(zoom * 100)} %</span>
              <button
                type="button"
                className={estilos.zoomBoton}
                disabled={zoom >= ZOOM_MAX}
                onClick={() => setZoom((z) => Math.min(ZOOM_MAX, Math.round((z + 0.1) * 10) / 10))}
                aria-label="Acercar"
              >
                <Icon nombre="mas" tamano={16} />
              </button>
            </div>
            <p className={estilos.pista}>
              Pulsa «+» para elegir un nodo, o arrastra/haz clic desde el punto inferior de cualquier caja para unirla con otra.
            </p>
          </div>
        </div>

        {/* ---------------- Inspector ---------------- */}
        <aside className={estilos.inspector} aria-label="Nodo seleccionado">
          {nodoSeleccionado ? (
            <div className={estilos.inspectorCuerpo}>
              <div className={estilos.inspectorTitulo}>
                <p className="rotulo">Nodo seleccionado</p>
                <h2 className={estilos.inspectorNombre}>{plantillaSeleccionada?.nombre ?? nodoSeleccionado.tipo}</h2>
              </div>

              {/* ---------- Inspector: Gesto o Comando de voz ---------- */}
              {nodoSeleccionado.plantilla === "gesto" ? (
                <div className={estilos.bloqueCampo}>
                  <p className="rotulo">Elige gesto o comando de voz</p>
                  {gestos.length === 0 && comandosVoz.length === 0 ? (
                    <div className={estilos.sinGestos}>
                      <p className={estilos.salidaTexto}>Todavía no tienes gestos ni comandos de voz grabados.</p>
                      <Boton variante="acento" compacto onClick={() => navegar("/registrar")}>
                        Grabar gesto o voz
                      </Boton>
                    </div>
                  ) : (
                    <>
                      <div className={estilos.gestosLista} role="radiogroup" aria-label="Gestos y comandos de voz">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={gestoId === ""}
                          className={[estilos.gestoChip, gestoId === "" ? estilos.gestoChipActivo : ""].join(" ")}
                          onClick={() => seleccionarGestoEnFlujo("")}
                        >
                          <Icon nombre="flujos" tamano={14} />
                          <span>Sin asignar (reutilizable)</span>
                        </button>
                        {comandosVoz.map((c) => {
                          const activo = c.id === gestoId;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              role="radio"
                              aria-checked={activo}
                              className={[estilos.gestoChip, activo ? estilos.gestoChipActivo : ""].join(" ")}
                              onClick={() => seleccionarGestoEnFlujo(c.id)}
                            >
                              <Icon nombre="volumen" tamano={14} />
                              <span>{c.nombre}</span>
                            </button>
                          );
                        })}
                        {gestos.map((g) => {
                          const activo = g.id === gestoId;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              role="radio"
                              aria-checked={activo}
                              className={[estilos.gestoChip, activo ? estilos.gestoChipActivo : ""].join(" ")}
                              onClick={() => seleccionarGestoEnFlujo(g.id)}
                            >
                              <Icon nombre="mano" tamano={14} />
                              <span>{g.nombre}</span>
                            </button>
                          );
                        })}
                      </div>
                      {comandoVozSeleccionado ? (
                        <Boton
                          variante="contorno"
                          compacto
                          icono="volumen"
                          disabled={oyendoVoz}
                          onClick={() => {
                            setOyendoVoz(true);
                            reproducirComandoVoz(comandoVozSeleccionado, () => setOyendoVoz(false));
                          }}
                        >
                          {oyendoVoz ? "Oyendo…" : "Oír comando"}
                        </Boton>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}

              {/* ---------- Inspector: Abrir / Cerrar aplicación ---------- */}
              {nodoSeleccionado.plantilla === "abrir-app" || nodoSeleccionado.plantilla === "cerrar-app" ? (
                <>
                  <div className={estilos.bloqueCampo}>
                    <p className="rotulo">Aplicación</p>
                    {renderSelectorApps(nodoSeleccionado.config?.aplicacion, (a) => {
                      actualizarSeleccionado({
                        titulo: a.nombre,
                        config: { aplicacion: a.id, nombreApp: a.nombre, iconoApp: a.icono },
                      });
                    })}
                  </div>
                  {nodoSeleccionado.plantilla === "abrir-app" ? (
                    <CampoLinea
                      etiqueta="Argumentos (opcional)"
                      caja
                      valor={nodoSeleccionado.config?.argumentos ?? ""}
                      onChange={(v) => actualizarSeleccionado({ config: { argumentos: v } })}
                      placeholder="Ej.: C:\proyectos"
                    />
                  ) : null}
                </>
              ) : null}

              {/* ---------- Inspector: Abrir URL ---------- */}
              {nodoSeleccionado.plantilla === "abrir-url" ? (
                <>
                  <Selector
                    etiqueta="Navegador"
                    caja
                    opciones={NAVEGADORES_DETECTADOS.map((n) => n.nombre)}
                    valor={
                      NAVEGADORES_DETECTADOS.find((n) => n.id === (nodoSeleccionado.config?.navegador ?? "chrome"))?.nombre ??
                      "Chrome"
                    }
                    onChange={(nombreNav) => {
                      const nav = NAVEGADORES_DETECTADOS.find((n) => n.nombre === nombreNav);
                      actualizarSeleccionado({ config: { navegador: nav?.id ?? "chrome" } });
                    }}
                  />
                  <div className={estilos.bloqueCampo}>
                    <label className="rotulo" htmlFor="inspector-url">
                      URL
                    </label>
                    <textarea
                      id="inspector-url"
                      className={estilos.areaUrl}
                      rows={2}
                      spellCheck={false}
                      placeholder="https://youtube.com"
                      value={nodoSeleccionado.config?.url ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        const tituloCorto = val.trim().replace(/^https?:\/\//i, "") || "Abrir URL";
                        actualizarSeleccionado({ titulo: tituloCorto, config: { url: val } });
                      }}
                    />
                  </div>
                  <div className={estilos.inspectorAjuste}>
                    <span>Ventana nueva</span>
                    <Interruptor
                      activo={nodoSeleccionado.config?.ventanaNueva ?? true}
                      onChange={(v) => actualizarSeleccionado({ config: { ventanaNueva: v } })}
                      etiqueta="Ventana nueva"
                    />
                  </div>
                  <div className={estilos.inspectorAjuste}>
                    <span>Modo incógnito</span>
                    <Interruptor
                      activo={nodoSeleccionado.config?.incognito ?? false}
                      onChange={(v) => actualizarSeleccionado({ config: { incognito: v } })}
                      etiqueta="Modo incógnito"
                    />
                  </div>
                </>
              ) : null}

              {/* ---------- Inspector: Buscar en la web ---------- */}
              {nodoSeleccionado.plantilla === "buscar-web" ? (
                <CampoLinea
                  etiqueta="Texto a buscar"
                  caja
                  valor={nodoSeleccionado.config?.consulta ?? ""}
                  onChange={(v) => actualizarSeleccionado({ titulo: v.trim() || "Buscar en Google", config: { consulta: v } })}
                  placeholder="Ej.: clima Cali hoy"
                />
              ) : null}

              {/* ---------- Inspector: Atajo de teclado ---------- */}
              {nodoSeleccionado.plantilla === "atajo-teclado" ? (
                <CampoLinea
                  etiqueta="Combinación de teclas"
                  caja
                  valor={nodoSeleccionado.config?.combinacion ?? ""}
                  onChange={(v) => actualizarSeleccionado({ titulo: v.trim() || "Atajo", config: { combinacion: v } })}
                  placeholder="Ej.: Ctrl + Alt + T o →"
                />
              ) : null}

              {/* ---------- Inspector: Escribir / Hablar / Notificación ---------- */}
              {nodoSeleccionado.plantilla === "escribir" ||
              nodoSeleccionado.plantilla === "hablar" ||
              nodoSeleccionado.plantilla === "notificacion" ? (
                <>
                  <CampoLinea
                    etiqueta="Mensaje"
                    caja
                    valor={nodoSeleccionado.config?.texto ?? ""}
                    onChange={(v) => actualizarSeleccionado({ titulo: v.trim() || "Sin texto", config: { texto: v } })}
                    placeholder="Escribe el texto o usa {{api}}…"
                  />
                  <p className={estilos.notaChica}>
                    Tip: escribe <code>{"{{api}}"}</code> para insertar la respuesta del nodo Petición API anterior.
                  </p>
                </>
              ) : null}

              {/* ---------- Inspector: Comando ---------- */}
              {nodoSeleccionado.plantilla === "comando" ? (
                <CampoLinea
                  etiqueta="Comando de PowerShell"
                  caja
                  valor={nodoSeleccionado.config?.comando ?? ""}
                  onChange={(v) => actualizarSeleccionado({ titulo: v.trim() || "Comando", config: { comando: v } })}
                  placeholder="Ej.: echo Hola mundo"
                />
              ) : null}

              {/* ---------- Inspector: Petición API ---------- */}
              {nodoSeleccionado.plantilla === "peticion-api" ? (
                <>
                  <Selector
                    etiqueta="Método HTTP"
                    caja
                    opciones={["GET", "POST", "PUT", "PATCH", "DELETE"]}
                    valor={nodoSeleccionado.config?.metodoApi ?? "GET"}
                    onChange={(val) => {
                      const metodo = val as MetodoApi;
                      const host = (nodoSeleccionado.config?.url ?? "")
                        .trim()
                        .replace(/^https?:\/\//i, "")
                        .split("/")[0];
                      actualizarSeleccionado({
                        titulo: host ? `${metodo} ${host}` : `${metodo} API`,
                        config: { metodoApi: metodo },
                      });
                    }}
                  />
                  <div className={estilos.bloqueCampo}>
                    <label className="rotulo" htmlFor="inspector-api-url">
                      URL del endpoint o webhook
                    </label>
                    <textarea
                      id="inspector-api-url"
                      className={estilos.areaUrl}
                      rows={2}
                      spellCheck={false}
                      placeholder="https://api.ejemplo.com/v1/recurso"
                      value={nodoSeleccionado.config?.url ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        const metodo = nodoSeleccionado.config?.metodoApi ?? "GET";
                        const host = val.trim().replace(/^https?:\/\//i, "").split("/")[0];
                        actualizarSeleccionado({
                          titulo: host ? `${metodo} ${host}` : `${metodo} API`,
                          config: { url: val },
                        });
                      }}
                    />
                  </div>
                  <div className={estilos.bloqueCampo}>
                    <label className="rotulo" htmlFor="inspector-api-headers">
                      Cabeceras (opcional)
                    </label>
                    <textarea
                      id="inspector-api-headers"
                      className={estilos.areaUrl}
                      rows={2}
                      spellCheck={false}
                      placeholder={"Authorization: Bearer tu_token\nX-Api-Key: 12345"}
                      value={nodoSeleccionado.config?.cabecerasApi ?? ""}
                      onChange={(e) => actualizarSeleccionado({ config: { cabecerasApi: e.target.value } })}
                    />
                  </div>
                  {(nodoSeleccionado.config?.metodoApi ?? "GET") !== "GET" ? (
                    <div className={estilos.bloqueCampo}>
                      <label className="rotulo" htmlFor="inspector-api-body">
                        Cuerpo JSON o texto
                      </label>
                      <textarea
                        id="inspector-api-body"
                        className={estilos.areaUrl}
                        rows={3}
                        spellCheck={false}
                        placeholder={'{"content": "Hola desde Señas Vivas"}'}
                        value={nodoSeleccionado.config?.cuerpoApi ?? ""}
                        onChange={(e) => actualizarSeleccionado({ config: { cuerpoApi: e.target.value } })}
                      />
                    </div>
                  ) : null}
                  <CampoLinea
                    etiqueta="Campo JSON a extraer (opcional)"
                    caja
                    valor={nodoSeleccionado.config?.extraerApi ?? ""}
                    onChange={(v) => actualizarSeleccionado({ config: { extraerApi: v } })}
                    placeholder="Ej.: fact o choices.0.message.content"
                  />
                  <div className={estilos.inspectorAjuste}>
                    <span>Mostrar respuesta en pantalla</span>
                    <Interruptor
                      activo={nodoSeleccionado.config?.mostrarRespuesta ?? true}
                      onChange={(v) => actualizarSeleccionado({ config: { mostrarRespuesta: v } })}
                      etiqueta="Mostrar respuesta en pantalla"
                    />
                  </div>
                  <p className={estilos.notaChica}>
                    Pasa la respuesta a los nodos siguientes escribiendo <code>{"{{api}}"}</code> en Hablar texto, Notificación o Escribir.
                  </p>
                </>
              ) : null}

              {/* ---------- Inspector: Herramienta MCP ---------- */}
              {nodoSeleccionado.plantilla === "herramienta-mcp" ? (
                <>
                  <div className={estilos.bloqueCampo}>
                    <label className="rotulo" htmlFor="inspector-mcp-servidor">
                      Servidor MCP
                    </label>
                    <select
                      id="inspector-mcp-servidor"
                      className={estilos.selectCompacto}
                      value={nodoSeleccionado.config?.mcpServidorId ?? ""}
                      onChange={(e) => {
                        const srv = servidoresMcp.find((s) => s.id === e.target.value);
                        const primeraTool = srv?.herramientas[0]?.nombre ?? "";
                        actualizarSeleccionado({
                          titulo: primeraTool ? `MCP · ${primeraTool}` : srv ? `MCP · ${srv.nombre}` : "Herramienta MCP",
                          config: {
                            mcpServidorId: srv?.id ?? "",
                            mcpServidorNombre: srv?.nombre ?? "",
                            mcpHerramienta: primeraTool,
                          },
                        });
                      }}
                    >
                      <option value="">Elegir servidor MCP…</option>
                      {servidoresMcp.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nombre} ({s.herramientas.length} herramientas)
                        </option>
                      ))}
                    </select>
                  </div>

                  {(() => {
                    const srvSel = servidoresMcp.find((s) => s.id === nodoSeleccionado.config?.mcpServidorId);
                    const tools = srvSel?.herramientas ?? [];
                    return (
                      <div className={estilos.bloqueCampo}>
                        <label className="rotulo" htmlFor="inspector-mcp-tool">
                          Herramienta
                        </label>
                        {tools.length > 0 ? (
                          <select
                            id="inspector-mcp-tool"
                            className={estilos.selectCompacto}
                            value={nodoSeleccionado.config?.mcpHerramienta ?? ""}
                            onChange={(e) => {
                              const tool = e.target.value;
                              actualizarSeleccionado({
                                titulo: tool ? `MCP · ${tool}` : "Herramienta MCP",
                                config: { mcpHerramienta: tool },
                              });
                            }}
                          >
                            {tools.map((t) => (
                              <option key={t.nombre} value={t.nombre}>
                                {t.nombre}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <CampoLinea
                            etiqueta="Nombre de herramienta"
                            etiquetaOculta
                            caja
                            valor={nodoSeleccionado.config?.mcpHerramienta ?? ""}
                            onChange={(v) =>
                              actualizarSeleccionado({
                                titulo: v.trim() ? `MCP · ${v.trim()}` : "Herramienta MCP",
                                config: { mcpHerramienta: v },
                              })
                            }
                            placeholder="Conecta un servidor en Loto · MCP"
                          />
                        )}
                      </div>
                    );
                  })()}

                  <div className={estilos.bloqueCampo}>
                    <label className="rotulo" htmlFor="inspector-mcp-args">
                      Argumentos JSON
                    </label>
                    <textarea
                      id="inspector-mcp-args"
                      className={estilos.areaUrl}
                      rows={3}
                      spellCheck={false}
                      placeholder={'{"path": "C:\\\\Users"}'}
                      value={nodoSeleccionado.config?.mcpArgumentos ?? "{}"}
                      onChange={(e) => actualizarSeleccionado({ config: { mcpArgumentos: e.target.value } })}
                    />
                  </div>

                  <div className={estilos.inspectorAjuste}>
                    <span>Mostrar respuesta en pantalla</span>
                    <Interruptor
                      activo={nodoSeleccionado.config?.mostrarRespuesta ?? true}
                      onChange={(v) => actualizarSeleccionado({ config: { mostrarRespuesta: v } })}
                      etiqueta="Mostrar respuesta MCP en pantalla"
                    />
                  </div>
                  <p className={estilos.notaChica}>
                    Usa <code>{"{{mcp}}"}</code> o <code>{"{{api}}"}</code> en los nodos siguientes (Hablar texto, Notificación) para usar el resultado.
                  </p>
                </>
              ) : null}

              {/* ---------- Inspector: Loto ---------- */}
              {nodoSeleccionado.plantilla === "agente-ia" ? (
                <>
                  <div className={estilos.bloqueCampo}>
                    <label className="rotulo" htmlFor="inspector-agente-objetivo">
                      Instrucción para Loto
                    </label>
                    <textarea
                      id="inspector-agente-objetivo"
                      className={estilos.areaUrl}
                      rows={3}
                      placeholder="Ej.: Mira mi pantalla y resume los puntos principales."
                      value={nodoSeleccionado.config?.agenteObjetivo ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        actualizarSeleccionado({
                          titulo: val.trim().slice(0, 28) || "Loto",
                          config: { agenteObjetivo: val },
                        });
                      }}
                    />
                  </div>
                  <div className={estilos.inspectorAjuste}>
                    <span>Lectura de pantalla y control visual</span>
                    <Interruptor
                      activo={nodoSeleccionado.config?.agenteModoSkydive ?? true}
                      onChange={(v) => actualizarSeleccionado({ config: { agenteModoSkydive: v } })}
                      etiqueta="Activar lectura de pantalla en este nodo"
                    />
                  </div>
                  <div className={estilos.inspectorAjuste}>
                    <span>Mostrar respuesta en pantalla</span>
                    <Interruptor
                      activo={nodoSeleccionado.config?.mostrarRespuesta ?? true}
                      onChange={(v) => actualizarSeleccionado({ config: { mostrarRespuesta: v } })}
                      etiqueta="Mostrar respuesta de Loto"
                    />
                  </div>
                  <p className={estilos.notaChica}>
                    Usa el modelo elegido en <strong>Loto</strong> (Gemini, Claude, OpenAI, OpenRouter u Ollama) y pasa la respuesta en <code>{"{{api}}"}</code>.
                  </p>
                </>
              ) : null}

              {/* ---------- Inspector: Esperar ---------- */}
              {nodoSeleccionado.plantilla === "esperar" ? (
                <div className={estilos.bloqueCampo}>
                  <label className="rotulo" htmlFor="inspector-segundos">
                    Segundos de espera
                  </label>
                  <input
                    id="inspector-segundos"
                    type="number"
                    min={0.5}
                    max={30}
                    step={0.5}
                    className={estilos.numeroEntrada}
                    value={nodoSeleccionado.config?.segundos ?? 1}
                    onChange={(e) => {
                      const s = Math.max(0.5, Math.min(30, Number(e.target.value) || 1));
                      actualizarSeleccionado({ titulo: `Esperar ${s} s`, config: { segundos: s } });
                    }}
                  />
                </div>
              ) : null}

              {/* ---------- Inspector: Condición ---------- */}
              {nodoSeleccionado.plantilla === "condicion" ? (
                <>
                  <div className={estilos.bloqueCampo}>
                    <p className="rotulo">Tipo de condición</p>
                    <div className={estilos.opcionesCol}>
                      {TIPOS_CONDICION.map((tc) => {
                        const activo = (nodoSeleccionado.config?.tipoCondicion ?? "hora_antes") === tc.id;
                        return (
                          <button
                            key={tc.id}
                            type="button"
                            className={[estilos.gestoChip, activo ? estilos.gestoChipActivo : ""].join(" ")}
                            onClick={() => {
                              const hora = nodoSeleccionado.config?.hora ?? 12;
                              const titulo =
                                tc.id === "app_abierta"
                                  ? `¿${nodoSeleccionado.config?.nombreApp || "App"} abierta?`
                                  : tc.id === "hora_antes"
                                    ? `¿Antes de las ${hora}:00?`
                                    : `¿Desde las ${hora}:00?`;
                              actualizarSeleccionado({ titulo, config: { tipoCondicion: tc.id } });
                            }}
                          >
                            {tc.etiqueta}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {(nodoSeleccionado.config?.tipoCondicion ?? "hora_antes") === "app_abierta" ? (
                    <div className={estilos.bloqueCampo}>
                      <p className="rotulo">Aplicación a comprobar</p>
                      {renderSelectorApps(nodoSeleccionado.config?.aplicacion, (a) => {
                        actualizarSeleccionado({
                          titulo: `¿${a.nombre} abierta?`,
                          config: { aplicacion: a.id, nombreApp: a.nombre, iconoApp: a.icono },
                        });
                      })}
                    </div>
                  ) : (
                    <div className={estilos.bloqueCampo}>
                      <label className="rotulo" htmlFor="inspector-hora">
                        Hora (0 a 23)
                      </label>
                      <input
                        id="inspector-hora"
                        type="number"
                        min={0}
                        max={23}
                        className={estilos.numeroEntrada}
                        value={nodoSeleccionado.config?.hora ?? 12}
                        onChange={(e) => {
                          const h = Math.max(0, Math.min(23, Math.round(Number(e.target.value) || 0)));
                          const esAntes = (nodoSeleccionado.config?.tipoCondicion ?? "hora_antes") === "hora_antes";
                          actualizarSeleccionado({
                            titulo: esAntes ? `¿Antes de las ${h}:00?` : `¿Desde las ${h}:00?`,
                            config: { hora: h },
                          });
                        }}
                      />
                    </div>
                  )}

                  <div className={estilos.bloqueCampo}>
                    <p className="rotulo">Agregar paso a rama</p>
                    <select
                      className={estilos.selectCompacto}
                      value={tipoSiguienteNodo}
                      onChange={(e) => setTipoSiguienteNodo(e.target.value)}
                      aria-label="Tipo de nodo a conectar"
                    >
                      {ACCIONES_RAMA.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.nombre}
                        </option>
                      ))}
                    </select>
                    <div className={estilos.botonesRama}>
                      <button
                        type="button"
                        className={estilos.ramaSiBtn}
                        onClick={() => {
                          const p = plantillaDe(tipoSiguienteNodo);
                          if (p) anadirDesdePlantilla(p, { desdeId: nodoSeleccionado.id, etiqueta: "Sí" });
                        }}
                      >
                        + Rama Sí
                      </button>
                      <button
                        type="button"
                        className={estilos.ramaNoBtn}
                        onClick={() => {
                          const p = plantillaDe(tipoSiguienteNodo);
                          if (p) anadirDesdePlantilla(p, { desdeId: nodoSeleccionado.id, etiqueta: "No" });
                        }}
                      >
                        + Rama No
                      </button>
                    </div>
                  </div>
                </>
              ) : null}

              {/* ---------- Inspector: Repetir ---------- */}
              {nodoSeleccionado.plantilla === "repetir" ? (
                <>
                  <div className={estilos.bloqueCampo}>
                    <label className="rotulo" htmlFor="inspector-veces">
                      Repeticiones (1 a 10)
                    </label>
                    <input
                      id="inspector-veces"
                      type="number"
                      min={1}
                      max={10}
                      className={estilos.numeroEntrada}
                      value={nodoSeleccionado.config?.veces ?? 2}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(10, Math.round(Number(e.target.value) || 1)));
                        actualizarSeleccionado({ titulo: `Repetir ${v} veces`, config: { veces: v } });
                      }}
                    />
                  </div>
                  <div className={estilos.bloqueCampo}>
                    <label className="rotulo" htmlFor="inspector-pausa">
                      Pausa entre repeticiones (ms)
                    </label>
                    <input
                      id="inspector-pausa"
                      type="number"
                      min={0}
                      max={5000}
                      step={100}
                      className={estilos.numeroEntrada}
                      value={nodoSeleccionado.config?.pausaEntreMs ?? 300}
                      onChange={(e) => {
                        const ms = Math.max(0, Math.min(5000, Math.round(Number(e.target.value) || 0)));
                        actualizarSeleccionado({ config: { pausaEntreMs: ms } });
                      }}
                    />
                  </div>
                  <div className={estilos.bloqueCampo}>
                    <p className="rotulo">Acción a repetir</p>
                    <select
                      className={estilos.selectCompacto}
                      value={tipoSiguienteNodo}
                      onChange={(e) => setTipoSiguienteNodo(e.target.value)}
                    >
                      {ACCIONES_RAMA.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.nombre}
                        </option>
                      ))}
                    </select>
                    <Boton
                      variante="contorno"
                      compacto
                      onClick={() => {
                        const p = plantillaDe(tipoSiguienteNodo);
                        if (p) anadirDesdePlantilla(p, { desdeId: nodoSeleccionado.id });
                      }}
                    >
                      + Conectar paso a repetir
                    </Boton>
                  </div>
                </>
              ) : null}

              {/* ---------- Conexiones manuales para unir cajas sueltas ---------- */}
              {otrosNodosConectables.length > 0 ? (
                <div className={estilos.bloqueCampo}>
                  <p className="rotulo">Unir con otra caja</p>
                  <select
                    className={estilos.selectCompacto}
                    value=""
                    aria-label="Conectar con otro nodo del lienzo"
                    onChange={(e) => {
                      const destinoId = e.target.value;
                      if (!destinoId) return;
                      completarConexion(nodoSeleccionado.id, destinoId);
                    }}
                  >
                    <option value="">Elegir nodo destino…</option>
                    {otrosNodosConectables.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.tipo}: {o.titulo}
                      </option>
                    ))}
                  </select>
                  {conexionesDeSeleccionado.length > 0 ? (
                    <div className={estilos.listaConexiones}>
                      {conexionesDeSeleccionado.map((c) => {
                        const dest = flujo.nodos.find((n) => n.id === c.hacia);
                        if (!dest) return null;
                        return (
                          <div key={`${c.desde}-${c.hacia}-${c.etiqueta ?? ""}`} className={estilos.itemConexion}>
                            <span>
                              {c.etiqueta ? `[${c.etiqueta}] ` : "→ "}
                              {dest.titulo}
                            </span>
                            <button
                              type="button"
                              className={estilos.desconectarBtn}
                              onClick={() => setFlujo((prev) => desconectarNodos(prev, c.desde, c.hacia))}
                            >
                              Quitar
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className={estilos.divisor} />
              <div className={estilos.salida}>
                <p className="rotulo">Cómo funciona</p>
                <p className={estilos.salidaTexto}>{textoSalida(nodoSeleccionado.plantilla)}</p>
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
            </div>
          ) : (
            <p className={estilos.vacio}>Selecciona un nodo del lienzo para configurar sus opciones.</p>
          )}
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
