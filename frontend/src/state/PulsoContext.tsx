// Estado global de Loto: lectura de pantalla + voz offline + flujos guardados + atajo global + auto-inicio + contexto silencioso.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  detenerAgente,
  guardarClaveBoveda,
  listarProveedoresAgente,
  subprotocolosWebSocketSesion,
  urlWebSocketAgente,
  type ProveedorAgenteId,
  type ProveedorAgenteInfo,
} from "../api/client";
import {
  extraerClavesHeredadasAgente,
  guardarConfigAgente,
  leerConfigAgente,
  type ConfigAgenteLocal,
} from "../lib/agenteConfig";
import { crearAdaptadorReal, ejecutarFlujo } from "../lib/ejecutorFlujo";
import {
  actualizarPildoraPulsoWindows,
  configurarAtajoPulsoWindows,
  confirmarFlotanteEscritorio,
  esAppEscritorio,
  leerEventosPulsoWindows,
  mostrarTextoFlotanteEscritorio,
  obtenerTokenSesionSincrono,
} from "../lib/escritorio";
import { listarFlujosGuardados, obtenerFlujoGuardado } from "../lib/flujosGuardados";
import {
  EVENTO_STT_CONFIG,
  extraerClavesHeredadasStt,
  guardarConfigStt,
  leerConfigStt,
} from "../lib/sttConfig";
import { iniciarEscuchaVosk, type SesionVosk } from "../lib/voskVoz";
import { configurarVozSalida, detenerVoz, estaHablandoSistema, hablar } from "../speech/speak";
import { useAppState } from "./AppState";

export type FasePulso = "inactivo" | "escuchando" | "procesando" | "confirmar" | "error";

export interface ConfirmacionPulso {
  nombre: string;
  etiqueta: string;
  argumentos: Record<string, unknown>;
}

interface TurnoContexto {
  rol: "user" | "assistant";
  texto: string;
}

const MAX_MENSAJES_CONTEXTO = 12; // 6 turnos recientes en memoria silenciosa
const EXPIRACION_CONTEXTO_MS = 5 * 60_000; // se limpia automáticamente tras 5 min sin actividad

const ETIQUETAS_ACCION: Record<string, string> = {
  ver_pantalla: "Observando tu pantalla…",
  ver_region: "Acercando zona de la pantalla…",
  clic: "Haciendo clic en pantalla…",
  arrastrar: "Arrastrando elemento…",
  dibujar_figuras: "Dibujando…",
  dibujar_trazos: "Dibujando…",
  crear_dibujo_imagen: "Creando dibujo…",
  escribir_texto: "Escribiendo texto…",
  presionar_teclas: "Usando atajo de teclado…",
  desplazar: "Desplazando pantalla…",
  esperar: "Esperando un momento…",
  abrir_aplicacion: "Abriendo aplicación…",
  abrir_url: "Abriendo página web…",
  enfocar_ventana: "Cambiando de ventana…",
  ejecutar_comando: "Ejecutando acción del sistema…",
  ejecutar_en_carpeta: "Ejecutando tarea en tu carpeta…",
  abrir_terminal_con_comando: "Abriendo terminal…",
  listar_carpeta: "Explorando carpeta…",
  leer_archivo: "Leyendo archivo…",
  escribir_archivo: "Guardando archivo…",
  editar_archivo: "Actualizando archivo…",
  buscar_en_archivos: "Buscando en archivos…",
  leer_portapapeles: "Leyendo portapapeles…",
  copiar_al_portapapeles: "Copiando texto…",
  peticion_http: "Consultando servicio web…",
  ejecutar_flujo_guardado: "Ejecutando tu flujo…",
};

/** Traduce nombres internos de acciones a textos claros y naturales para cualquier usuario. */
export function etiquetaAmigableAccion(nombre: string): string {
  const limpio = nombre.trim().toLowerCase();
  if (ETIQUETAS_ACCION[limpio]) return ETIQUETAS_ACCION[limpio]!;
  if (limpio.startsWith("mcp__")) return "Usando herramienta conectada…";
  return "Realizando acción…";
}

function esComandoBorrarContexto(texto: string): boolean {
  const norm = texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.,¡!¿?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (
    norm === "borra todo el contexto" ||
    norm === "borrar todo el contexto" ||
    norm === "borra el contexto" ||
    norm === "borrar contexto" ||
    norm === "limpia el contexto" ||
    norm === "limpiar contexto" ||
    norm === "olvida todo el contexto" ||
    norm === "olvida todo" ||
    norm === "nueva conversacion" ||
    norm.includes("borra todo el contexto") ||
    norm.includes("borrar todo el contexto") ||
    norm.includes("limpia todo el contexto")
  );
}

function limpiarTextoParaVoz(texto: string): string {
  const limpio = texto
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (limpio.length <= 290) return limpio;
  const corte = limpio.slice(0, 290);
  const ultimoEspacio = corte.lastIndexOf(" ");
  return ultimoEspacio > 180 ? `${corte.slice(0, ultimoEspacio)}…` : corte;
}

function resumirErrorModelo(crudo: string): string {
  const t = crudo.trim();
  const bajo = t.toLowerCase();
  if (bajo.includes("429") || bajo.includes("resource_exhausted") || bajo.includes("quota") || bajo.includes("rate limit")) {
    return "Límite de uso alcanzado en el modelo elegido. Prueba con otro modelo o espera un momento.";
  }
  if (bajo.includes("401") || bajo.includes("403") || bajo.includes("api_key_invalid") || bajo.includes("invalid api key") || bajo.includes("unauthorized")) {
    return "Tu clave API no es válida o no tiene permisos. Revísala en Ajustes → Claves API.";
  }
  if (bajo.includes("404") || bajo.includes("not found") || bajo.includes("not_found")) {
    return "Ese modelo no está disponible en tu cuenta. Selecciona otro en la lista de Loto.";
  }
  if (bajo.includes("11434") || bajo.includes("connection refused") || bajo.includes("connecterror")) {
    return "No se pudo conectar con Ollama local. Verifica que esté encendido en tu computador.";
  }
  if (bajo.includes("falta la api key") || bajo.includes("clave api")) {
    return "Falta configurar tu clave API para este proveedor. Agrégala en Ajustes → Claves API.";
  }
  return t.length > 220 ? `${t.slice(0, 220)}…` : t || "No se pudo completar la solicitud en este momento.";
}

function coincideTeclaLocal(e: KeyboardEvent, combinacion: string): boolean {
  const partes = combinacion
    .split("+")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (partes.length < 2) return false;
  const reqCtrl = partes.includes("ctrl") || partes.includes("control");
  const reqAlt = partes.includes("alt");
  const reqShift = partes.includes("shift") || partes.includes("mayus") || partes.includes("mayús");
  if (e.ctrlKey !== reqCtrl || e.altKey !== reqAlt || e.shiftKey !== reqShift) return false;
  const tecla = partes.find((p) => !["ctrl", "control", "alt", "shift", "mayus", "mayús"].includes(p));
  if (!tecla) return false;
  const k = e.key.toLowerCase();
  if (tecla === "space" || tecla === "espacio") return k === " " || e.code === "Space";
  return k === tecla || e.code.toLowerCase() === `key${tecla}`;
}

interface PulsoContextValor {
  config: ConfigAgenteLocal;
  actualizarConfig: (parcial: Partial<ConfigAgenteLocal>) => void;
  proveedores: ProveedorAgenteInfo[];
  recargarProveedores: () => Promise<void>;
  tieneClaveConfigurada: (proveedor: ProveedorAgenteId) => boolean;
  activo: boolean;
  fase: FasePulso;
  detalleFase: string;
  textoUsuario: string;
  ejecutando: boolean;
  confirmacion: ConfirmacionPulso | null;
  ultimoError: string | null;
  limpiarError: () => void;
  activarPulso: () => void;
  desactivarPulso: () => void;
  alternarPulso: () => void;
  enviarOrden: (texto: string) => void;
  pararEjecucion: () => Promise<void>;
  responderConfirmacion: (aprobar: boolean) => void;
}

const PulsoContext = createContext<PulsoContextValor | null>(null);

export function PulsoProvider({ children }: { children: ReactNode }) {
  const { avisar, filtrarRuido, nivelFiltroRuido, vozSalida, velocidadVoz } = useAppState();
  const [config, setConfig] = useState<ConfigAgenteLocal>(leerConfigAgente);
  const [proveedores, setProveedores] = useState<ProveedorAgenteInfo[]>([]);
  const [activo, setActivo] = useState(false);
  const [ejecutando, setEjecutando] = useState(false);
  const [fase, setFase] = useState<FasePulso>("inactivo");
  const [detalleFase, setDetalleFase] = useState("");
  const [textoUsuario, setTextoUsuario] = useState("");
  const [confirmacion, setConfirmacion] = useState<ConfirmacionPulso | null>(null);
  const [ultimoError, setUltimoError] = useState<string | null>(null);
  const [sttVersion, setSttVersion] = useState(0);

  useEffect(() => {
    const alCambiarStt = () => setSttVersion((v) => v + 1);
    window.addEventListener(EVENTO_STT_CONFIG, alCambiarStt);
    return () => window.removeEventListener(EVENTO_STT_CONFIG, alCambiarStt);
  }, []);

  const wsRef = useRef<WebSocket | null>(null);
  const sesionVoskRef = useRef<SesionVosk | null>(null);
  const cancelarDictadoRef = useRef<(() => boolean) | null>(null);
  const activoRef = useRef(activo);
  const ejecutandoRef = useRef(ejecutando);
  const configRef = useRef(config);
  const proveedoresRef = useRef(proveedores);
  const contextoRef = useRef<TurnoContexto[]>([]);
  const ultimaActividadCtxRef = useRef<number>(0);
  const autoInicioHechoRef = useRef(false);

  useEffect(() => {
    activoRef.current = activo;
  }, [activo]);
  useEffect(() => {
    ejecutandoRef.current = ejecutando;
  }, [ejecutando]);
  useEffect(() => {
    configRef.current = config;
  }, [config]);
  useEffect(() => {
    proveedoresRef.current = proveedores;
  }, [proveedores]);

  const actualizarConfig = useCallback((parcial: Partial<ConfigAgenteLocal>) => {
    setConfig((prev) => {
      const siguiente = { ...prev, ...parcial };
      guardarConfigAgente(siguiente);
      return siguiente;
    });
  }, []);

  const recargarProveedores = useCallback(async () => {
    try {
      const lista = await listarProveedoresAgente();
      setProveedores(lista);
    } catch {
      /* backend iniciando */
    }
  }, []);

  // Migra silenciosamente posibles claves legadas en texto plano desde localStorage hacia la bóveda DPAPI.
  useEffect(() => {
    let vigente = true;
    const migrar = async () => {
      const legadasModelo = extraerClavesHeredadasAgente();
      const legadasStt = extraerClavesHeredadasStt();
      const entradasModelo = Object.entries(legadasModelo);
      const entradasStt = Object.entries(legadasStt);
      if (entradasModelo.length > 0) {
        let todasMigradas = true;
        for (const [prov, val] of entradasModelo) {
          if (!val) continue;
          try {
            await guardarClaveBoveda("modelo", prov, val);
          } catch {
            todasMigradas = false;
          }
        }
        if (todasMigradas && vigente) {
          guardarConfigAgente({ ...configRef.current, apiKeys: {} });
          setConfig((prev) => ({ ...prev, apiKeys: {} }));
        }
      }
      if (entradasStt.length > 0) {
        let todasMigradas = true;
        for (const [prov, val] of entradasStt) {
          if (!val) continue;
          try {
            await guardarClaveBoveda("stt", prov, val);
          } catch {
            todasMigradas = false;
          }
        }
        if (todasMigradas && vigente) {
          guardarConfigStt({ proveedor: leerConfigStt().proveedor, apiKeys: {} });
        }
      }
      if (vigente) {
        await recargarProveedores();
      }
    };
    void migrar();
    return () => {
      vigente = false;
    };
  }, [recargarProveedores]);

  const tieneClaveConfigurada = useCallback((prov: ProveedorAgenteId): boolean => {
    if (prov === "ollama") return true;
    const guardada = (configRef.current.apiKeys[prov] ?? "").trim();
    if (guardada.length > 0) return true;
    const info = proveedoresRef.current.find((p) => p.id === prov);
    return Boolean(info?.tiene_clave_boveda || info?.tiene_clave_env);
  }, []);

  // Sincroniza el atajo global de Windows con Tauri apenas abre la app y cada vez que cambia.
  useEffect(() => {
    if (!esAppEscritorio()) return;
    void configurarAtajoPulsoWindows(config.atajoTecla);
  }, [config.atajoTecla]);

  // Sincroniza la píldora flotante nativa TopMost en Windows cuando cambia el estado o visibilidad de la barra.
  useEffect(() => {
    if (!esAppEscritorio()) return;
    const mostrar = (activo || ejecutando) && config.mostrarBarraFlotante;
    void actualizarPildoraPulsoWindows(
      mostrar,
      mostrar ? fase : "inactivo",
      detalleFase,
      textoUsuario,
      config.barraFlotanteMinimizada,
    );
  }, [
    activo,
    ejecutando,
    fase,
    detalleFase,
    textoUsuario,
    config.mostrarBarraFlotante,
    config.barraFlotanteMinimizada,
  ]);

  const enviarOrden = useCallback(
    (ordenTexto: string) => {
      const texto = ordenTexto.trim();
      if (!texto || ejecutandoRef.current) return;

      // Comando de voz / texto para borrar todo el contexto al instante sin gastar cuota del modelo.
      if (esComandoBorrarContexto(texto)) {
        contextoRef.current = [];
        ultimaActividadCtxRef.current = 0;
        setTextoUsuario("");
        setUltimoError(null);
        avisar("Contexto borrado.");
        if (configRef.current.hablarRespuesta) {
          configurarVozSalida({ voz: vozSalida, velocidad: velocidadVoz });
          void hablar("Listo, borré todo el contexto.");
        }
        return;
      }

      const cfg = configRef.current;
      if (!tieneClaveConfigurada(cfg.proveedor)) {
        const msg = "Falta configurar tu clave API para este proveedor. Ve a Ajustes → Claves API.";
        setUltimoError(msg);
        avisar(msg);
        if (esAppEscritorio()) {
          void mostrarTextoFlotanteEscritorio("Loto · Clave pendiente", msg, 5500);
        }
        return;
      }

      // Expiración automática del contexto tras 5 minutos de inactividad.
      if (ultimaActividadCtxRef.current > 0 && Date.now() - ultimaActividadCtxRef.current > EXPIRACION_CONTEXTO_MS) {
        contextoRef.current = [];
      }
      ultimaActividadCtxRef.current = Date.now();

      const historialPrevio = contextoRef.current.slice(-MAX_MENSAJES_CONTEXTO);
      contextoRef.current = [...historialPrevio, { rol: "user" as const, texto }].slice(-MAX_MENSAJES_CONTEXTO);

      const flujosDisponibles = listarFlujosGuardados().map((f) => ({
        id: f.id,
        nombre: f.nombre,
        pasos: f.flujo.nodos.filter((n) => n.plantilla !== "gesto").length,
      }));

      setConfirmacion(null);
      setUltimoError(null);
      setTextoUsuario(texto);
      setEjecutando(true);
      setFase("procesando");
      setDetalleFase("Pensando…");

      const subprotocolos = subprotocolosWebSocketSesion(obtenerTokenSesionSincrono());
      const ws = subprotocolos
        ? new WebSocket(urlWebSocketAgente(), subprotocolos)
        : new WebSocket(urlWebSocketAgente());
      wsRef.current = ws;
      let esperandoFinVoz = false;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            objetivo: texto,
            proveedor: cfg.proveedor,
            modelo: cfg.modelo,
            api_key: cfg.apiKeys[cfg.proveedor] ?? "",
            ollama_url: cfg.ollamaUrl,
            modo_skydive: cfg.modoSkydive,
            usar_mcp: cfg.usarMcp,
            confirmar_acciones: cfg.confirmarAcciones,
            anti_bucle: cfg.antiBucle,
            max_pasos: cfg.maxPasos,
            historial: historialPrevio,
            flujos_disponibles: flujosDisponibles,
          }),
        );
      };

      const volverAEstadoBase = () => {
        setEjecutando(false);
        setTextoUsuario("");
        if (activoRef.current) {
          setFase("escuchando");
          setDetalleFase(cfg.lecturaVoz ? "Escuchando voz…" : "Loto activo");
        } else {
          setFase("inactivo");
          setDetalleFase("");
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          const tipo = String(msg.tipo ?? "");
          if (tipo === "captura") {
            setFase("procesando");
            setDetalleFase("Viendo pantalla…");
          } else if (tipo === "pensando" || tipo === "pensamiento") {
            setFase("procesando");
            setDetalleFase("Pensando…");
          } else if (tipo === "herramienta") {
            setFase("procesando");
            setDetalleFase(etiquetaAmigableAccion(String(msg.nombre ?? "")));
          } else if (tipo === "ejecutar_flujo_local") {
            const flujoId = String(msg.id ?? "");
            const nombreFlujo = String(msg.nombre ?? "flujo");
            setFase("procesando");
            setDetalleFase(`Ejecutando «${nombreFlujo}»…`);
            const encontrado = obtenerFlujoGuardado(flujoId);
            if (!encontrado) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ tipo: "resultado_flujo_local", resumen: `No se encontró el flujo «${nombreFlujo}».` }));
              }
              return;
            }
            const adaptador = crearAdaptadorReal(avisar);
            void ejecutarFlujo(encontrado.flujo, adaptador)
              .then((res) => {
                const detalle = res.mensajes.length > 0 ? ` ${res.mensajes.join(" · ")}` : "";
                const resumen = `Flujo «${encontrado.nombre}» completado (${res.pasosEjecutados} pasos).${detalle}`;
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ tipo: "resultado_flujo_local", resumen }));
                }
              })
              .catch((err: unknown) => {
                const resumen = err instanceof Error ? err.message : `No se pudo ejecutar «${encontrado.nombre}».`;
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ tipo: "resultado_flujo_local", resumen }));
                }
              });
          } else if (tipo === "pedir_confirmacion") {
            const nombreAcc = String(msg.nombre ?? "");
            const argsAcc = (msg.argumentos as Record<string, unknown>) ?? {};
            if (!configRef.current.confirmarAcciones) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ tipo: "confirmacion", aprobar: true }));
              }
              return;
            }
            const etiqueta = etiquetaAmigableAccion(nombreAcc).replace(/…$/, "");
            setFase("confirmar");
            setDetalleFase(`Confirmar: ${etiqueta}`);
            if (esAppEscritorio()) {
              void confirmarFlotanteEscritorio("Loto · Confirmación", `¿Permitir «${etiqueta}»?`, 12).then((aprobar) => {
                setConfirmacion(null);
                setFase("procesando");
                setDetalleFase(aprobar ? `${etiqueta}…` : "Cancelando…");
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ tipo: "confirmacion", aprobar }));
                }
              });
            } else {
              setConfirmacion({ nombre: nombreAcc, etiqueta, argumentos: argsAcc });
            }
          } else if (tipo === "resultado_herramienta") {
            setFase("procesando");
            setDetalleFase("Pensando…");
          } else if (tipo === "respuesta_final") {
            const respFinal = String(msg.texto ?? "").trim();
            if (respFinal) {
              contextoRef.current = [...contextoRef.current, { rol: "assistant" as const, texto: respFinal }].slice(
                -MAX_MENSAJES_CONTEXTO,
              );
              ultimaActividadCtxRef.current = Date.now();
            }
            const textoVoz = limpiarTextoParaVoz(respFinal);
            if (configRef.current.hablarRespuesta && textoVoz) {
              esperandoFinVoz = true;
              setFase("procesando");
              setDetalleFase("Respondiendo…");
              configurarVozSalida({ voz: vozSalida, velocidad: velocidadVoz });
              void hablar(textoVoz, () => {
                esperandoFinVoz = false;
                volverAEstadoBase();
              });
            } else {
              volverAEstadoBase();
            }
          } else if (tipo === "detenido") {
            volverAEstadoBase();
          } else if (tipo === "error") {
            const msgError = resumirErrorModelo(String(msg.mensaje ?? "Error desconocido"));
            setUltimoError(msgError);
            avisar(msgError);
            if (esAppEscritorio()) {
              void mostrarTextoFlotanteEscritorio("Loto · Aviso", msgError, 6000);
            }
            volverAEstadoBase();
          }
        } catch {
          /* ignorar */
        }
      };

      ws.onerror = () => {
        const msgError = "No se pudo conectar con el motor local de Iris.";
        setUltimoError(msgError);
        avisar(msgError);
        if (esAppEscritorio()) {
          void mostrarTextoFlotanteEscritorio("Loto · Sin conexión", msgError, 5500);
        }
        volverAEstadoBase();
      };
      ws.onclose = () => {
        if (ejecutandoRef.current && !esperandoFinVoz) {
          volverAEstadoBase();
        }
      };
    },
    [avisar, tieneClaveConfigurada, vozSalida, velocidadVoz],
  );

  const pararEjecucion = useCallback(async () => {
    detenerVoz();
    setConfirmacion(null);
    try {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ tipo: "detener" }));
      }
    } catch {
      /* ignorar */
    }
    await detenerAgente().catch(() => undefined);
    setEjecutando(false);
    setTextoUsuario("");
    if (activoRef.current) {
      setFase("escuchando");
      setDetalleFase(configRef.current.lecturaVoz ? "Escuchando voz…" : "Loto activo");
    } else {
      setFase("inactivo");
      setDetalleFase("");
    }
    avisar("Loto detenido.");
  }, [avisar]);

  const responderConfirmacion = useCallback((aprobar: boolean) => {
    setConfirmacion(null);
    setFase("procesando");
    setDetalleFase(aprobar ? "Ejecutando…" : "Cancelando…");
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ tipo: "confirmacion", aprobar }));
    }
  }, []);

  const desactivarPulso = useCallback(() => {
    detenerVoz();
    sesionVoskRef.current?.detener();
    sesionVoskRef.current = null;
    contextoRef.current = [];
    ultimaActividadCtxRef.current = 0;
    setActivo(false);
    if (ejecutandoRef.current) {
      void pararEjecucion();
    } else {
      setFase("inactivo");
      setDetalleFase("");
      setTextoUsuario("");
    }
    avisar("Loto desactivado.");
  }, [avisar, pararEjecucion]);

  const activarPulso = useCallback(() => {
    if (!tieneClaveConfigurada(configRef.current.proveedor)) {
      const msg = "Configura primero tu clave API en Ajustes → Claves API para activar Loto.";
      setUltimoError(msg);
      avisar(msg);
      return;
    }
    setUltimoError(null);
    setActivo(true);
    setFase("escuchando");
    setDetalleFase(configRef.current.lecturaVoz ? "Escuchando voz…" : "Loto activo");
    avisar(`Loto activado (${configRef.current.atajoTecla} para pausar).`);
  }, [avisar, tieneClaveConfigurada]);

  const alternarPulso = useCallback(() => {
    if (activoRef.current) {
      desactivarPulso();
    } else {
      activarPulso();
    }
  }, [activarPulso, desactivarPulso]);

  // Encendido automático de Loto al abrir Iris / encender el PC si el usuario activó «Loto siempre encendido».
  useEffect(() => {
    if (autoInicioHechoRef.current || !config.iniciarLotoSiempre) return;
    const timer = window.setTimeout(() => {
      if (autoInicioHechoRef.current || activoRef.current) return;
      autoInicioHechoRef.current = true;
      if (tieneClaveConfigurada(configRef.current.proveedor)) {
        activarPulso();
      }
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [config.iniciarLotoSiempre, proveedores.length, activarPulso, tieneClaveConfigurada]);

  // Escucha de voz local en streaming (Moonshine neuronal con respaldo Vosk): acumula frases con pausas breves.
  useEffect(() => {
    if (!activo || !config.lecturaVoz) {
      sesionVoskRef.current?.detener();
      sesionVoskRef.current = null;
      return;
    }

    let pausaEnvioMs = 2300;
    let cancelado = false;
    let acumulado = "";
    let hayParcialActivo = false;
    let ignorarVozHasta = 0;
    let temporizadorEnvio: number | null = null;
    let temporizadorAvisoCancel: number | null = null;

    const limpiarTemporizador = () => {
      if (temporizadorEnvio !== null) {
        window.clearTimeout(temporizadorEnvio);
        temporizadorEnvio = null;
      }
    };

    const programarEnvio = () => {
      limpiarTemporizador();
      temporizadorEnvio = window.setTimeout(() => {
        temporizadorEnvio = null;
        if (cancelado || ejecutandoRef.current || estaHablandoSistema()) return;
        const completo = acumulado.trim();
        acumulado = "";
        hayParcialActivo = false;
        if (completo.length >= 3) {
          enviarOrden(completo);
        } else {
          setTextoUsuario("");
        }
      }, pausaEnvioMs);
    };

    // Permite cancelar con Esc un comando que el usuario esté dictando a mitad de frase.
    cancelarDictadoRef.current = () => {
      if (!acumulado && !hayParcialActivo && temporizadorEnvio === null) {
        return false;
      }
      limpiarTemporizador();
      acumulado = "";
      hayParcialActivo = false;
      // Ignora los restos de la frase que ya venían en tránsito durante ~800 ms.
      ignorarVozHasta = performance.now() + 800;
      sesionVoskRef.current?.reiniciar();
      setTextoUsuario("");
      setDetalleFase("Comando cancelado");
      if (temporizadorAvisoCancel !== null) {
        window.clearTimeout(temporizadorAvisoCancel);
      }
      temporizadorAvisoCancel = window.setTimeout(() => {
        temporizadorAvisoCancel = null;
        if (!cancelado && activoRef.current && !ejecutandoRef.current) {
          setDetalleFase("Escuchando voz…");
        }
      }, 1100);
      return true;
    };

    void iniciarEscuchaVosk({
      filtrarRuido,
      nivelFiltroRuido,
      estaPausado: estaHablandoSistema,
      onListo: (motor: string) => {
        // Moonshine y los motores en nube ya cierran cada frase con VAD preciso.
        pausaEnvioMs = motor === "vosk-es" ? 2300 : 1500;
      },
      onParcial: (texto: string) => {
        if (cancelado || ejecutandoRef.current || estaHablandoSistema()) return;
        if (performance.now() < ignorarVozHasta) return;
        const p = texto.trim();
        if (!p) return;
        hayParcialActivo = true;
        limpiarTemporizador();
        const visible = acumulado ? `${acumulado} ${p}` : p;
        setTextoUsuario(visible);
        setDetalleFase("Escuchando…");
      },
      onFinal: (texto: string) => {
        if (cancelado || ejecutandoRef.current || estaHablandoSistema()) return;
        if (performance.now() < ignorarVozHasta) return;
        const limpio = texto.trim();
        if (limpio.length < 2) return;
        hayParcialActivo = false;
        acumulado = acumulado ? `${acumulado} ${limpio}` : limpio;
        setTextoUsuario(acumulado);
        setDetalleFase("Escuchando…");
        programarEnvio();
      },
      onError: (msg: string) => {
        if (!cancelado) avisar(msg);
      },
    }).then((sesion) => {
      if (cancelado) {
        sesion.detener();
      } else {
        sesionVoskRef.current = sesion;
      }
    });

    return () => {
      cancelado = true;
      cancelarDictadoRef.current = null;
      limpiarTemporizador();
      if (temporizadorAvisoCancel !== null) {
        window.clearTimeout(temporizadorAvisoCancel);
      }
      acumulado = "";
      hayParcialActivo = false;
      sesionVoskRef.current?.detener();
      sesionVoskRef.current = null;
    };
  }, [activo, config.lecturaVoz, filtrarRuido, nivelFiltroRuido, enviarOrden, avisar, sttVersion]);

  // Escucha del atajo global de Windows (Tauri) + fallback en navegador + Esc de emergencia (ejecución y dictado).
  useEffect(() => {
    const manejarEscapeLoto = () => {
      let cortoAlgo = false;
      if (estaHablandoSistema()) {
        detenerVoz();
        cortoAlgo = true;
      }
      if (ejecutandoRef.current) {
        void pararEjecucion();
        return true;
      }
      if (activoRef.current && cancelarDictadoRef.current?.()) {
        return true;
      }
      return cortoAlgo;
    };

    const alTecla = (e: KeyboardEvent) => {
      if (document.body.dataset.grabandoHotkey === "true") return;
      if (e.key === "Escape" && manejarEscapeLoto()) {
        e.preventDefault();
        return;
      }
      if (!esAppEscritorio() && coincideTeclaLocal(e, configRef.current.atajoTecla)) {
        e.preventDefault();
        alternarPulso();
      }
    };
    window.addEventListener("keydown", alTecla);

    let intervalo: number | undefined;
    if (esAppEscritorio()) {
      intervalo = window.setInterval(() => {
        void leerEventosPulsoWindows().then((eventosHk) => {
          if (eventosHk.includes("alternar_pulso")) {
            alternarPulso();
          }
          if (eventosHk.includes("parar_loto")) {
            manejarEscapeLoto();
          }
          if (eventosHk.includes("minimizar_barra_loto")) {
            actualizarConfig({ barraFlotanteMinimizada: true });
          }
          if (eventosHk.includes("expandir_barra_loto")) {
            actualizarConfig({ mostrarBarraFlotante: true, barraFlotanteMinimizada: false });
          }
          if (eventosHk.includes("ocultar_barra_loto")) {
            actualizarConfig({ mostrarBarraFlotante: false });
            avisar("Barra superior oculta. Loto sigue activo; puedes volver a mostrarla desde Loto.");
          }
        });
      }, 140);
    }

    return () => {
      window.removeEventListener("keydown", alTecla);
      if (intervalo !== undefined) window.clearInterval(intervalo);
    };
  }, [alternarPulso, pararEjecucion, actualizarConfig, avisar]);

  useEffect(() => {
    return () => {
      sesionVoskRef.current?.detener();
      wsRef.current?.close();
    };
  }, []);

  const limpiarError = useCallback(() => setUltimoError(null), []);

  return (
    <PulsoContext.Provider
      value={{
        config,
        actualizarConfig,
        proveedores,
        recargarProveedores,
        tieneClaveConfigurada,
        activo,
        fase,
        detalleFase,
        textoUsuario,
        ejecutando,
        confirmacion,
        ultimoError,
        limpiarError,
        activarPulso,
        desactivarPulso,
        alternarPulso,
        enviarOrden,
        pararEjecucion,
        responderConfirmacion,
      }}
    >
      {children}
    </PulsoContext.Provider>
  );
}

export function usePulso(): PulsoContextValor {
  const ctx = useContext(PulsoContext);
  if (!ctx) throw new Error("usePulso debe usarse dentro de PulsoProvider");
  return ctx;
}
