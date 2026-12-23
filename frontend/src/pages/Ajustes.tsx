// Pantalla de Ajustes organizada por pestañas + buscador global + Claves API + Conexiones MCP.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {
  descubrirHerramientasMcp,
  ejecutarHerramientaMcp,
  eliminarClaveBoveda,
  eliminarServidorMcp,
  guardarClaveBoveda,
  guardarServidorMcp,
  listarClavesBoveda,
  listarServidoresMcp,
  obtenerEstadoCamaraVirtual,
  type EstadoBovedaClavesApi,
  type EstadoCamaraVirtualApi,
  type ProveedorAgenteId,
  type ServidorMcpApi,
} from "../api/client";
import { useCamara } from "../camera/CamaraContext";
import { PRESETS_CAMARA } from "../camera/filtrosCamara";
import { Icon, type NombreIcono } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { Interruptor } from "../components/ui/Interruptor";
import { SelectIris } from "../components/ui/SelectIris";
import { Selector } from "../components/ui/Selector";
import {
  listarSalidasAudio,
  solicitarPermisoSalidasAudio,
  soportaEnrutamientoSalida,
  type DispositivoSalidaAudio,
} from "../lib/audioSalida";
import {
  PERFILES_CAMARA_VIRTUAL,
  type CalidadCamaraVirtual,
} from "../lib/camaraVirtual";
import {
  configurarAutoinicioWindows,
  esAppEscritorio,
  obtenerAutoinicioWindows,
  parsearCabecerasApi,
} from "../lib/escritorio";
import { combinacionDesdeEvento, type HotkeysGlobales } from "../lib/hotkeys";
import {
  guardarConfigStt,
  leerConfigStt,
  notificarCambioStt,
  PROVEEDORES_STT,
  type ConfigSttLocal,
  type ProveedorSttConClave,
  type ProveedorSttId,
} from "../lib/sttConfig";
import type { NivelFiltroRuido } from "../lib/voskVoz";
import {
  probarSalidaVideollamada,
  probarVozSalida,
  VOCES_SALIDA,
  type VelocidadVoz,
} from "../speech/speak";
import { useAppState } from "../state/AppState";
import { usePulso } from "../state/PulsoContext";
import estilos from "./Ajustes.module.css";

type TabAjustesId = "general" | "claves" | "voz" | "camara" | "mcp";

const TABS_AJUSTES: { id: TabAjustesId; nombre: string; icono: NombreIcono }[] =
  [
    { id: "general", nombre: "General", icono: "ajustes" },
    { id: "claves", nombre: "Claves API", icono: "rayo" },
    { id: "voz", nombre: "Voz y audio", icono: "volumen" },
    { id: "camara", nombre: "Cámara", icono: "ventana" },
    { id: "mcp", nombre: "Conexiones MCP", icono: "cuadricula" },
  ];

const PROVEEDORES_CLAVE: Array<{
  id: ProveedorAgenteId;
  nombre: string;
  descripcion: string;
  placeholder: string;
  enlace: string;
  esLocal?: boolean;
}> = [
  {
    id: "gemini",
    nombre: "Google Gemini",
    descripcion:
      "Modelos Gemini 4 y 3.5 Flash-Lite (visión rápida y herramientas).",
    placeholder: "AIzaSy…",
    enlace: "https://aistudio.google.com/apikey",
  },
  {
    id: "claude",
    nombre: "Anthropic Claude",
    descripcion: "Modelos Claude Sonnet 5.6, Opus 5.6 y Haiku 5.5.",
    placeholder: "sk-ant-…",
    enlace: "https://console.anthropic.com/",
  },
  {
    id: "openai",
    nombre: "OpenAI",
    descripcion:
      "Modelos GPT-6.2 Sol, GPT-6.3 Astra, GPT-6.1 Terra y GPT-6 Luna.",
    placeholder: "sk-proj-…",
    enlace: "https://platform.openai.com/api-keys",
  },
  {
    id: "openrouter",
    nombre: "OpenRouter",
    descripcion:
      "Acceso unificado a 200+ modelos (Gemini, Claude, OpenAI, Qwen y modelos :free).",
    placeholder: "sk-or-v1-…",
    enlace: "https://openrouter.ai/keys",
  },
  {
    id: "ollama",
    nombre: "Ollama (Local en tu PC)",
    descripcion:
      "No requiere clave API. Indica la dirección local donde corre Ollama.",
    placeholder: "http://127.0.0.1:11434",
    enlace: "https://ollama.com/",
    esLocal: true,
  },
];

const VELOCIDADES_VOZ: { id: VelocidadVoz; etiqueta: string }[] = [
  { id: "-15%", etiqueta: "Más lenta" },
  { id: "+0%", etiqueta: "Normal" },
  { id: "+10%", etiqueta: "Ágil" },
  { id: "+20%", etiqueta: "Rápida" },
];

const NIVELES_RUIDO: { id: NivelFiltroRuido; etiqueta: string }[] = [
  { id: "suave", etiqueta: "Suave" },
  { id: "medio", etiqueta: "Medio" },
  { id: "fuerte", etiqueta: "Fuerte" },
];

const FILAS_HOTKEY: {
  campo: keyof HotkeysGlobales;
  etiqueta: string;
  descripcion: string;
}[] = [
  {
    campo: "escucha",
    etiqueta: "Modo escucha (Voz y Cámara)",
    descripcion:
      "Activa o pausa ambos a la vez desde cualquier app de Windows.",
  },
  {
    campo: "voz",
    etiqueta: "Micrófono (comandos de voz)",
    descripcion: "Activa o pausa solo los atajos por voz offline.",
  },
  {
    campo: "camara",
    etiqueta: "Cámara (gestos)",
    descripcion: "Activa o pausa solo los atajos por cámara.",
  },
];

const PLANTILLAS_MCP: Array<{
  etiqueta: string;
  nombre: string;
  transporte: "stdio" | "http";
  comando: string;
  argumentos: string;
  url: string;
}> = [
  {
    etiqueta: "Archivos locales",
    nombre: "Archivos",
    transporte: "stdio",
    comando: "npx",
    argumentos: "-y @modelcontextprotocol/server-filesystem C:\\Users",
    url: "",
  },
  {
    etiqueta: "Playwright (navegador)",
    nombre: "Playwright",
    transporte: "stdio",
    comando: "npx",
    argumentos: "@playwright/mcp@0.0.28",
    url: "",
  },
  {
    etiqueta: "Fetch web",
    nombre: "Fetch",
    transporte: "stdio",
    comando: "uvx",
    argumentos: "mcp-server-fetch",
    url: "",
  },
  {
    etiqueta: "Servidor HTTP remoto",
    nombre: "MCP Remoto",
    transporte: "http",
    comando: "",
    argumentos: "",
    url: "http://127.0.0.1:3000/mcp",
  },
];

function dividirArgumentos(texto: string): string[] {
  const resultado: string[] = [];
  const regex = /"([^"]+)"|'([^']+)'|(\S+)/g;
  let match: RegExpExecArray | null = regex.exec(texto);
  while (match !== null) {
    resultado.push(match[1] ?? match[2] ?? match[3] ?? "");
    match = regex.exec(texto);
  }
  return resultado;
}

function normalizarTextoBusqueda(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

interface BloqueAjuste {
  id: string;
  tab: TabAjustesId;
  tabNombre: string;
  palabras: string;
  contenido: ReactNode;
}

export function Ajustes() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { dispositivos, dispositivoId, elegir, estado } = useCamara();
  const {
    modoEscucha,
    alternarModoEscucha,
    escuchaVoz,
    alternarEscuchaVoz,
    filtrarRuido,
    alternarFiltrarRuido,
    nivelFiltroRuido,
    setNivelFiltroRuido,
    modoVideollamada,
    setModoVideollamada,
    salidaVideollamadaId,
    elegirSalidaVideollamada,
    escucharEnParlantes,
    setEscucharEnParlantes,
    autoHablarVideollamada,
    setAutoHablarVideollamada,
    camaraVirtualActiva,
    setCamaraVirtualActiva,
    camaraVirtualSubtitulos,
    setCamaraVirtualSubtitulos,
    camaraVirtualPuntos,
    setCamaraVirtualPuntos,
    camaraVirtualCalidad,
    setCamaraVirtualCalidad,
    vozSalida,
    setVozSalida,
    velocidadVoz,
    setVelocidadVoz,
    filtrosCamara,
    aplicarPresetCamara,
    actualizarFiltroCamara,
    restablecerFiltrosCamara,
    hotkeys,
    actualizarHotkey,
    restablecerHotkeys,
    avisar,
  } = useAppState();
  const {
    config: configLoto,
    actualizarConfig: actualizarLoto,
    proveedores,
    recargarProveedores,
  } = usePulso();

  const tabInicial =
    (searchParams.get("tab") as TabAjustesId | null) ?? "general";
  const [tabActiva, setTabActiva] = useState<TabAjustesId>(
    TABS_AJUSTES.some((t) => t.id === tabInicial) ? tabInicial : "general",
  );
  const [busqueda, setBusqueda] = useState("");
  const provQuery = searchParams.get("proveedor") as ProveedorAgenteId | null;
  const [proveedorClaveSel, setProveedorClaveSel] = useState<ProveedorAgenteId>(
    PROVEEDORES_CLAVE.some((p) => p.id === provQuery)
      ? provQuery!
      : configLoto.proveedor,
  );
  const [mostrarClaveModelo, setMostrarClaveModelo] = useState(false);
  const [borradorClaveModelo, setBorradorClaveModelo] = useState("");
  const [guardandoClaveModelo, setGuardandoClaveModelo] = useState(false);

  const [configStt, setConfigStt] = useState<ConfigSttLocal>(leerConfigStt);
  const [mostrarClaveStt, setMostrarClaveStt] = useState(false);
  const [borradorClaveStt, setBorradorClaveStt] = useState("");
  const [guardandoClaveStt, setGuardandoClaveStt] = useState(false);

  const [bovedaClaves, setBovedaClaves] = useState<EstadoBovedaClavesApi>({
    cifrado: "dpapi",
    modelo: {},
    stt: {},
  });

  const recargarBoveda = useCallback(async () => {
    try {
      const estado = await listarClavesBoveda();
      setBovedaClaves(estado);
    } catch {
      /* backend iniciando */
    }
  }, []);

  useEffect(() => {
    void recargarBoveda();
  }, [recargarBoveda]);

  const actualizarStt = useCallback((parcial: Partial<ConfigSttLocal>) => {
    setConfigStt((prev) => {
      const siguiente: ConfigSttLocal = { ...prev, ...parcial };
      guardarConfigStt(siguiente);
      return siguiente;
    });
  }, []);

  const enEscritorio = esAppEscritorio();
  const soportaSink = soportaEnrutamientoSalida();
  const [probandoVoz, setProbandoVoz] = useState(false);
  const [autoinicio, setAutoinicio] = useState(false);
  const [grabandoCampo, setGrabandoCampo] = useState<
    keyof HotkeysGlobales | "loto" | null
  >(null);
  const [salidasAudio, setSalidasAudio] = useState<DispositivoSalidaAudio[]>(
    [],
  );
  const [cargandoSalidas, setCargandoSalidas] = useState(false);
  const [probandoVirtual, setProbandoVirtual] = useState(false);
  const [estadoCamVirtual, setEstadoCamVirtual] =
    useState<EstadoCamaraVirtualApi | null>(null);
  const [cargandoCamVirtual, setCargandoCamVirtual] = useState(false);

  // Estado Conexiones MCP
  const [servidoresMcp, setServidoresMcp] = useState<ServidorMcpApi[]>([]);
  const [cargandoMcp, setCargandoMcp] = useState(false);
  const [mcpNombre, setMcpNombre] = useState("");
  const [mcpTransporte, setMcpTransporte] = useState<"stdio" | "http">("stdio");
  const [mcpComando, setMcpComando] = useState("npx");
  const [mcpArgs, setMcpArgs] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpCabeceras, setMcpCabeceras] = useState("");
  const [guardandoMcp, setGuardandoMcp] = useState(false);
  const [descubriendoId, setDescubriendoId] = useState<string | null>(null);
  const [pruebaTool, setPruebaTool] = useState<{
    servidorId: string;
    herramienta: string;
  } | null>(null);
  const [pruebaArgs, setPruebaArgs] = useState("{}");
  const [pruebaResultado, setPruebaResultado] = useState("");
  const [probandoTool, setProbandoTool] = useState(false);

  useEffect(() => {
    const param = searchParams.get("tab") as TabAjustesId | null;
    if (param && TABS_AJUSTES.some((t) => t.id === param)) {
      setTabActiva(param);
    }
  }, [searchParams]);

  const seleccionarTab = (id: TabAjustesId) => {
    setTabActiva(id);
    setBusqueda("");
    setSearchParams({ tab: id }, { replace: true });
  };

  const cargarServidoresMcp = useCallback(async () => {
    setCargandoMcp(true);
    try {
      setServidoresMcp(await listarServidoresMcp());
    } catch {
      /* backend iniciando */
    } finally {
      setCargandoMcp(false);
    }
  }, []);

  useEffect(() => {
    void cargarServidoresMcp();
  }, [cargarServidoresMcp]);

  const cargarEstadoCamVirtual = useCallback(async () => {
    setCargandoCamVirtual(true);
    try {
      setEstadoCamVirtual(await obtenerEstadoCamaraVirtual());
    } catch {
      setEstadoCamVirtual(null);
    } finally {
      setCargandoCamVirtual(false);
    }
  }, []);

  useEffect(() => {
    void cargarEstadoCamVirtual();
  }, [cargarEstadoCamVirtual]);

  const cargarSalidas = useCallback(
    async (pedirPermiso = false) => {
      setCargandoSalidas(true);
      try {
        const lista = pedirPermiso
          ? await solicitarPermisoSalidasAudio()
          : await listarSalidasAudio();
        setSalidasAudio(lista);
        if (!salidaVideollamadaId && lista.length > 0) {
          const preferida = lista.find((d) => d.esCableVirtual) ?? lista[0]!;
          elegirSalidaVideollamada(preferida.id, preferida.etiqueta);
        }
      } catch {
        setSalidasAudio([]);
      } finally {
        setCargandoSalidas(false);
      }
    },
    [salidaVideollamadaId, elegirSalidaVideollamada],
  );

  useEffect(() => {
    void cargarSalidas(false);
  }, [cargarSalidas]);

  useEffect(() => {
    if (!enEscritorio) return;
    let vigente = true;
    obtenerAutoinicioWindows()
      .then((activoWin) => {
        if (vigente) setAutoinicio(activoWin);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [enEscritorio]);

  // Grabación en vivo de atajos globales (incluyendo Loto).
  useEffect(() => {
    if (!grabandoCampo) {
      delete document.body.dataset.grabandoHotkey;
      return;
    }
    document.body.dataset.grabandoHotkey = "true";

    const alTecla = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setGrabandoCampo(null);
        return;
      }
      const combo = combinacionDesdeEvento(e);
      if (!combo) return;

      if (grabandoCampo === "loto") {
        actualizarLoto({ atajoTecla: combo });
        setGrabandoCampo(null);
        avisar(`Tecla de Loto actualizada a «${combo}».`);
        return;
      }

      const duplicado = (
        Object.entries(hotkeys) as [keyof HotkeysGlobales, string][]
      ).find(
        ([k, v]) =>
          k !== grabandoCampo && v.toLowerCase() === combo.toLowerCase(),
      );
      if (duplicado) {
        avisar(
          `«${combo}» ya está asignado a otro atajo. Elige una combinación diferente.`,
        );
        return;
      }

      actualizarHotkey(grabandoCampo, combo);
      setGrabandoCampo(null);
      avisar(`Atajo actualizado a «${combo}».`);
    };

    window.addEventListener("keydown", alTecla, true);
    return () => {
      window.removeEventListener("keydown", alTecla, true);
      delete document.body.dataset.grabandoHotkey;
    };
  }, [grabandoCampo, hotkeys, actualizarHotkey, actualizarLoto, avisar]);

  const cambiarAutoinicio = (habilitar: boolean) => {
    setAutoinicio(habilitar);
    configurarAutoinicioWindows(habilitar)
      .then((ok) => {
        setAutoinicio(ok);
        avisar(
          ok
            ? "Iris se abrirá al encender tu PC."
            : "Inicio automático con Windows desactivado.",
        );
      })
      .catch((e: unknown) => {
        setAutoinicio(!habilitar);
        avisar(
          e instanceof Error
            ? e.message
            : "No se pudo cambiar el inicio automático.",
        );
      });
  };

  const hayCableVirtual = salidasAudio.some((d) => d.esCableVirtual);

  const alternarVideollamada = (activar: boolean) => {
    if (activar && !salidaVideollamadaId && salidasAudio.length > 0) {
      const preferida =
        salidasAudio.find((d) => d.esCableVirtual) ?? salidasAudio[0]!;
      elegirSalidaVideollamada(preferida.id, preferida.etiqueta);
    }
    setModoVideollamada(activar);
    avisar(
      activar
        ? "Modo videollamada activado."
        : "Modo videollamada desactivado.",
    );
  };

  const probarMicroVirtual = async () => {
    const idDestino = salidaVideollamadaId || salidasAudio[0]?.id || "default";
    setProbandoVirtual(true);
    try {
      await probarSalidaVideollamada(idDestino, escucharEnParlantes);
      const nombre =
        salidasAudio.find((d) => d.id === idDestino)?.etiqueta ??
        "dispositivo elegido";
      avisar(`Audio de prueba enviado a «${nombre}».`);
    } catch (e) {
      avisar(
        e instanceof Error
          ? e.message
          : "No se pudo probar la salida de audio.",
      );
    } finally {
      setProbandoVirtual(false);
    }
  };

  const guardarNuevoMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mcpNombre.trim()) {
      avisar("Escribe un nombre para la conexión MCP.");
      return;
    }
    if (mcpTransporte === "stdio" && !mcpComando.trim()) {
      avisar("Indica el comando local (por ejemplo npx o uvx).");
      return;
    }
    if (mcpTransporte === "http" && !mcpUrl.trim()) {
      avisar("Indica la URL del servidor MCP.");
      return;
    }
    setGuardandoMcp(true);
    try {
      const guardado = await guardarServidorMcp({
        nombre: mcpNombre.trim(),
        transporte: mcpTransporte,
        activo: true,
        comando: mcpTransporte === "stdio" ? mcpComando.trim() : "",
        argumentos: mcpTransporte === "stdio" ? dividirArgumentos(mcpArgs) : [],
        url: mcpTransporte === "http" ? mcpUrl.trim() : "",
        cabeceras:
          mcpTransporte === "http" ? parsearCabecerasApi(mcpCabeceras) : {},
      });
      setServidoresMcp((prev) => [
        ...prev.filter((s) => s.id !== guardado.id),
        guardado,
      ]);
      setMcpNombre("");
      setMcpArgs("");
      setMcpUrl("");
      setMcpCabeceras("");
      avisar(
        `Conexión «${guardado.nombre}» guardada. Pulsa «Descubrir herramientas».`,
      );
    } catch (err) {
      avisar(
        err instanceof Error
          ? err.message
          : "No se pudo guardar la conexión MCP.",
      );
    } finally {
      setGuardandoMcp(false);
    }
  };

  const descubrirTools = async (srv: ServidorMcpApi) => {
    setDescubriendoId(srv.id);
    try {
      const tools = await descubrirHerramientasMcp(srv.id);
      setServidoresMcp((prev) =>
        prev.map((s) => (s.id === srv.id ? { ...s, herramientas: tools } : s)),
      );
      avisar(`«${srv.nombre}»: ${tools.length} herramientas descubiertas.`);
    } catch (e) {
      avisar(
        e instanceof Error
          ? e.message
          : `No se pudo conectar con «${srv.nombre}».`,
      );
    } finally {
      setDescubriendoId(null);
    }
  };

  const borrarServidor = async (srv: ServidorMcpApi) => {
    try {
      await eliminarServidorMcp(srv.id);
      setServidoresMcp((prev) => prev.filter((s) => s.id !== srv.id));
      avisar(`Conexión «${srv.nombre}» eliminada.`);
    } catch (e) {
      avisar(
        e instanceof Error ? e.message : "No se pudo eliminar la conexión.",
      );
    }
  };

  const alternarServidorActivo = async (
    srv: ServidorMcpApi,
    estadoActivo: boolean,
  ) => {
    try {
      const act = await guardarServidorMcp({ ...srv, activo: estadoActivo });
      setServidoresMcp((prev) =>
        prev.map((s) =>
          s.id === srv.id ? { ...act, herramientas: srv.herramientas } : s,
        ),
      );
    } catch {
      /* ignorar */
    }
  };

  const correrPruebaTool = async () => {
    if (!pruebaTool) return;
    setProbandoTool(true);
    setPruebaResultado("");
    try {
      const args = pruebaArgs.trim()
        ? (JSON.parse(pruebaArgs) as Record<string, unknown>)
        : {};
      const res = await ejecutarHerramientaMcp(
        pruebaTool.servidorId,
        pruebaTool.herramienta,
        args,
      );
      setPruebaResultado(res.texto);
    } catch (e) {
      setPruebaResultado(
        e instanceof Error ? e.message : "Error probando herramienta.",
      );
    } finally {
      setProbandoTool(false);
    }
  };

  const etiquetasCamaras = dispositivos.map((d) => d.etiqueta);
  const camaraActual =
    dispositivos.find((d) => d.id === dispositivoId)?.etiqueta ??
    etiquetasCamaras[0] ??
    "";

  const bloques: BloqueAjuste[] = [
      // ───────────── GENERAL ─────────────
      {
        id: "arranque",
        tab: "general",
        tabNombre: "General",
        palabras: "inicio arranque encender windows prender pc loto siempre prendido automatico abrir",
        contenido: (
          <section className={estilos.tarjeta}>
            <div className={estilos.tarjetaCabecera}>
              <div>
                <h2 className={estilos.nombre}>Inicio y disponibilidad</h2>
                <p className={estilos.detalle}>
                  Controla cómo arranca Iris y si Loto se enciende solo apenas inicies tu computador.
                </p>
              </div>
            </div>

          <div className={estilos.filasInternas}>
            {enEscritorio ? (
              <div className={estilos.filaInterna}>
                <div className={estilos.hotkeyTextos}>
                  <span className={estilos.hotkeyEtiqueta}>
                    Abrir Iris al encender Windows
                  </span>
                  <span className={estilos.hotkeyDesc}>
                    Inicia Iris automáticamente cuando prendes tu computador.
                  </span>
                </div>
                <Interruptor
                  activo={autoinicio}
                  onChange={cambiarAutoinicio}
                  etiqueta="Abrir Iris al encender Windows"
                />
              </div>
            ) : null}

              <div className={estilos.filaInterna}>
                <div className={estilos.hotkeyTextos}>
                  <span className={estilos.hotkeyEtiqueta}>
                    Mantener Loto siempre encendido al abrir Iris
                  </span>
                  <span className={estilos.hotkeyDesc}>
                    Enciende automáticamente el asistente Loto al iniciar la app o encender tu PC (guardado en caché).
                  </span>
                </div>
                <Interruptor
                  activo={configLoto.iniciarLotoSiempre}
                  onChange={(v) => {
                    actualizarLoto({ iniciarLotoSiempre: v });
                    avisar(
                      v
                        ? "Loto se encenderá automáticamente al abrir Iris."
                        : "Encendido automático de Loto desactivado.",
                    );
                  }}
                  etiqueta="Mantener Loto siempre encendido al abrir Iris"
                />
              </div>

              <div className={estilos.filaInterna}>
                <div className={estilos.hotkeyTextos}>
                  <span className={estilos.hotkeyEtiqueta}>
                    Escucha de comandos de voz offline
                  </span>
                  <span className={estilos.hotkeyDesc}>
                    Mantiene tus atajos por voz activos en segundo plano mientras Iris esté abierto.
                  </span>
                </div>
                <Interruptor
                  activo={escuchaVoz}
                  onChange={alternarEscuchaVoz}
                  etiqueta="Escucha de comandos de voz"
                />
              </div>

            <div className={estilos.filaInterna}>
              <div className={estilos.hotkeyTextos}>
                <span className={estilos.hotkeyEtiqueta}>
                  Escucha de atajos por cámara
                </span>
                <span className={estilos.hotkeyDesc}>
                  Vigila tus gestos en segundo plano para disparar atajos con
                  señas.
                </span>
              </div>
              <Interruptor
                activo={modoEscucha}
                onChange={alternarModoEscucha}
                etiqueta="Escucha por cámara"
              />
            </div>
          </div>
        </section>
      ),
    },
    {
      id: "hotkeys",
      tab: "general",
      tabNombre: "General",
      palabras:
        "atajos teclas globales teclado combinacion ctrl alt loto microfono camara segundo plano",
      contenido: (
        <section className={estilos.tarjeta}>
          <div className={estilos.tarjetaCabecera}>
            <div>
              <h2 className={estilos.nombre}>Atajos globales de teclado</h2>
              <p className={estilos.detalle}>
                Funcionan desde cualquier página de Iris o desde cualquier
                programa de Windows mientras la app esté abierta.
              </p>
            </div>
            <button
              type="button"
              className={estilos.restablecerBtn}
              onClick={() => {
                setGrabandoCampo(null);
                restablecerHotkeys();
                actualizarLoto({ atajoTecla: "Ctrl + Alt + P" });
                avisar("Atajos de teclado restablecidos.");
              }}
            >
              Restablecer
            </button>
          </div>

          <div className={estilos.hotkeysLista}>
            <div className={estilos.hotkeyFila}>
              <div className={estilos.hotkeyTextos}>
                <span className={estilos.hotkeyEtiqueta}>
                  Activar o pausar Loto
                </span>
                <span className={estilos.hotkeyDesc}>
                  Enciende o apaga Loto desde cualquier página o ventana de
                  Windows.
                </span>
              </div>
              <button
                type="button"
                className={[
                  estilos.hotkeyTecla,
                  grabandoCampo === "loto" ? estilos.hotkeyGrabando : "",
                ].join(" ")}
                onClick={() =>
                  setGrabandoCampo(grabandoCampo === "loto" ? null : "loto")
                }
              >
                {grabandoCampo === "loto"
                  ? "Pulsa teclas… (Esc)"
                  : configLoto.atajoTecla}
              </button>
            </div>

            {FILAS_HOTKEY.map((item) => {
              const grabando = grabandoCampo === item.campo;
              return (
                <div key={item.campo} className={estilos.hotkeyFila}>
                  <div className={estilos.hotkeyTextos}>
                    <span className={estilos.hotkeyEtiqueta}>
                      {item.etiqueta}
                    </span>
                    <span className={estilos.hotkeyDesc}>
                      {item.descripcion}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={[
                      estilos.hotkeyTecla,
                      grabando ? estilos.hotkeyGrabando : "",
                    ].join(" ")}
                    onClick={() =>
                      setGrabandoCampo(grabando ? null : item.campo)
                    }
                  >
                    {grabando ? "Pulsa teclas… (Esc)" : hotkeys[item.campo]}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ),
    },

    // ───────────── CLAVES API ─────────────
    {
      id: "claves-api",
      tab: "claves",
      tabNombre: "Claves API",
      palabras:
        "api key claves token gemini claude openai openrouter ollama modelo loto cache boveda dpapi cifrado",
      contenido: (() => {
        const prov =
          PROVEEDORES_CLAVE.find((p) => p.id === proveedorClaveSel) ??
          PROVEEDORES_CLAVE[0]!;
        const infoBackend = proveedores.find((p) => p.id === prov.id);
        const infoBoveda = bovedaClaves.modelo[prov.id];
        const tieneBoveda = Boolean(infoBoveda?.configurada || infoBackend?.tiene_clave_boveda);

        const guardarClaveModeloActual = async () => {
          const limpia = borradorClaveModelo.trim();
          if (!limpia || prov.esLocal) return;
          setGuardandoClaveModelo(true);
          try {
            await guardarClaveBoveda("modelo", prov.id, limpia);
            setBorradorClaveModelo("");
            setMostrarClaveModelo(false);
            await Promise.all([recargarBoveda(), recargarProveedores()]);
            avisar(`Clave de ${prov.nombre} guardada cifrada (Windows DPAPI).`);
          } catch (e: unknown) {
            avisar(e instanceof Error ? e.message : "No se pudo guardar la clave.");
          } finally {
            setGuardandoClaveModelo(false);
          }
        };

        return (
          <section className={estilos.tarjeta}>
            <div className={estilos.tarjetaCabecera}>
              <div>
                <h2 className={estilos.nombre}>Claves API de modelos (Loto)</h2>
                <p className={estilos.detalle}>
                  Elige el proveedor para guardar o reemplazar su clave. Se
                  cifra con Windows DPAPI vinculada a tu usuario (nunca en texto plano).
                </p>
              </div>
              <a
                href={prov.enlace}
                target="_blank"
                rel="noopener noreferrer"
                className={estilos.enlaceSutil}
              >
                {prov.esLocal ? "Descargar Ollama ↗" : "Obtener clave ↗"}
              </a>
            </div>

            <div className={estilos.claveSelectGrid}>
              <div className={estilos.claveCampoCol}>
                <label
                  htmlFor="selector-proveedor-clave"
                  className={estilos.virtualEtiqueta}
                >
                  Proveedor de IA
                </label>
                <SelectIris
                  id="selector-proveedor-clave"
                  ariaLabel="Proveedor de IA para configurar clave API"
                  valor={prov.id}
                  opciones={PROVEEDORES_CLAVE.map((p) => {
                    const bInfo = proveedores.find((b) => b.id === p.id);
                    const enBoveda = Boolean(
                      bovedaClaves.modelo[p.id]?.configurada ||
                        bInfo?.tiene_clave_boveda,
                    );
                    const tieneLocal = p.esLocal
                      ? true
                      : enBoveda || Boolean(bInfo?.tiene_clave_env);
                    return {
                      valor: p.id,
                      etiqueta: p.nombre,
                      detalle: p.esLocal
                        ? "Local en tu PC"
                        : enBoveda
                          ? "Cifrada en bóveda"
                          : tieneLocal
                            ? "Activa en entorno"
                            : "Sin clave configurada",
                    };
                  })}
                  onChange={(v) => {
                    setProveedorClaveSel(v as ProveedorAgenteId);
                    setBorradorClaveModelo("");
                    setMostrarClaveModelo(false);
                  }}
                />
              </div>

              <div className={estilos.claveCampoCol}>
                <label
                  htmlFor="input-clave-modelo"
                  className={estilos.virtualEtiqueta}
                >
                  {prov.esLocal
                    ? "Dirección local"
                    : tieneBoveda
                      ? `Clave API de ${prov.nombre} · Guardada (${infoBoveda?.enmascarada || "••••"})`
                      : `Clave API de ${prov.nombre}`}
                </label>
                <div className={estilos.claveInputFila}>
                  <input
                    id="input-clave-modelo"
                    type={prov.esLocal || mostrarClaveModelo ? "text" : "password"}
                    className={estilos.claveInput}
                    value={prov.esLocal ? configLoto.ollamaUrl : borradorClaveModelo}
                    onChange={(e) => {
                      if (prov.esLocal) {
                        actualizarLoto({ ollamaUrl: e.target.value });
                      } else {
                        setBorradorClaveModelo(e.target.value);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (!prov.esLocal && e.key === "Enter" && borradorClaveModelo.trim()) {
                        e.preventDefault();
                        void guardarClaveModeloActual();
                      }
                    }}
                    placeholder={
                      prov.esLocal
                        ? prov.placeholder
                        : tieneBoveda
                          ? `Guardada cifrada (${infoBoveda?.enmascarada || "••••"}) — pega otra para reemplazar`
                          : infoBackend?.tiene_clave_env
                            ? "Clave activa en entorno (pega una aquí para cifrarla en bóveda)"
                            : prov.placeholder
                    }
                    aria-label={
                      prov.esLocal
                        ? "Dirección local de Ollama"
                        : `Clave API de ${prov.nombre}`
                    }
                  />
                  {!prov.esLocal && borradorClaveModelo.trim() ? (
                    <button
                      type="button"
                      className={estilos.restablecerBtn}
                      disabled={guardandoClaveModelo}
                      onClick={() => void guardarClaveModeloActual()}
                    >
                      {guardandoClaveModelo ? "Guardando…" : "Guardar"}
                    </button>
                  ) : null}
                  {!prov.esLocal ? (
                    <button
                      type="button"
                      className={estilos.restablecerBtn}
                      onClick={() => setMostrarClaveModelo((v) => !v)}
                    >
                      {mostrarClaveModelo ? "Ocultar" : "Mostrar"}
                    </button>
                  ) : null}
                  {!prov.esLocal && tieneBoveda ? (
                    <button
                      type="button"
                      className={estilos.restablecerBtn}
                      onClick={async () => {
                        try {
                          await eliminarClaveBoveda("modelo", prov.id);
                          setBorradorClaveModelo("");
                          await Promise.all([recargarBoveda(), recargarProveedores()]);
                          avisar(`Clave de ${prov.nombre} eliminada de la bóveda.`);
                        } catch (e: unknown) {
                          avisar(e instanceof Error ? e.message : "No se pudo eliminar la clave.");
                        }
                      }}
                    >
                      Borrar
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <p className={estilos.hotkeyDesc}>{prov.descripcion}</p>
          </section>
        );
      })(),
    },
    {
      id: "claves-stt",
      tab: "claves",
      tabNombre: "Claves API",
      palabras:
        "voz a texto stt reconocimiento dictado microfono moonshine vosk groq whisper deepgram nova openai api key nativo dpapi",
      contenido: (() => {
        const sttMeta =
          PROVEEDORES_STT.find((p) => p.id === configStt.proveedor) ??
          PROVEEDORES_STT[0]!;
        const esNativo = Boolean(sttMeta.esNativo);
        const infoBovedaStt = esNativo ? undefined : bovedaClaves.stt[sttMeta.id];
        const tieneBovedaStt = Boolean(infoBovedaStt?.configurada);

        const guardarClaveSttActual = async () => {
          const limpia = borradorClaveStt.trim();
          if (!limpia || esNativo) return;
          setGuardandoClaveStt(true);
          try {
            await guardarClaveBoveda("stt", sttMeta.id as ProveedorSttConClave, limpia);
            setBorradorClaveStt("");
            setMostrarClaveStt(false);
            await recargarBoveda();
            notificarCambioStt();
            avisar(`Clave de voz (${sttMeta.nombre.split("·")[0]!.trim()}) guardada cifrada (DPAPI).`);
          } catch (e: unknown) {
            avisar(e instanceof Error ? e.message : "No se pudo guardar la clave de voz.");
          } finally {
            setGuardandoClaveStt(false);
          }
        };

        return (
          <section className={estilos.tarjeta}>
            <div className={estilos.tarjetaCabecera}>
              <div>
                <h2 className={estilos.nombre}>
                  Reconocimiento de voz a texto (todo el sistema)
                </h2>
                <p className={estilos.detalle}>
                  Define el motor que transcribe tu micrófono en Loto, Atajos de
                  voz y grabación. Por defecto usa el motor nativo sin internet.
                </p>
              </div>
              {sttMeta.enlace ? (
                <a
                  href={sttMeta.enlace}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={estilos.enlaceSutil}
                >
                  Obtener clave ↗
                </a>
              ) : null}
            </div>

            <div className={estilos.claveSelectGrid}>
              <div className={estilos.claveCampoCol}>
                <label
                  htmlFor="selector-proveedor-stt"
                  className={estilos.virtualEtiqueta}
                >
                  Motor de voz a texto
                </label>
                <SelectIris
                  id="selector-proveedor-stt"
                  ariaLabel="Motor de reconocimiento de voz a texto"
                  valor={sttMeta.id}
                  opciones={PROVEEDORES_STT.map((p) => {
                    const tieneClave = p.esNativo
                      ? true
                      : Boolean(bovedaClaves.stt[p.id]?.configurada);
                    return {
                      valor: p.id,
                      etiqueta: p.nombre,
                      detalle: p.esNativo
                        ? p.detalle
                        : tieneClave
                          ? `${p.detalle} · Cifrada en bóveda`
                          : p.detalle,
                    };
                  })}
                  onChange={(v) => {
                    const siguiente = v as ProveedorSttId;
                    actualizarStt({ proveedor: siguiente });
                    setBorradorClaveStt("");
                    setMostrarClaveStt(false);
                    const meta = PROVEEDORES_STT.find((p) => p.id === siguiente);
                    if (meta) {
                      avisar(`Motor de voz cambiado a ${meta.nombre}.`);
                    }
                  }}
                />
              </div>

              <div className={estilos.claveCampoCol}>
                <label
                  htmlFor="input-clave-stt"
                  className={estilos.virtualEtiqueta}
                >
                  {esNativo
                    ? "Clave API (no requerida)"
                    : tieneBovedaStt
                      ? `Clave API de ${sttMeta.nombre.split("·")[0]!.trim()} · Guardada (${infoBovedaStt?.enmascarada || "••••"})`
                      : `Clave API de ${sttMeta.nombre.split("·")[0]!.trim()}`}
                </label>
                <div className={estilos.claveInputFila}>
                  <input
                    id="input-clave-stt"
                    type={esNativo || mostrarClaveStt ? "text" : "password"}
                    className={estilos.claveInput}
                    disabled={esNativo}
                    value={esNativo ? "" : borradorClaveStt}
                    onChange={(e) => {
                      if (esNativo) return;
                      setBorradorClaveStt(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (!esNativo && e.key === "Enter" && borradorClaveStt.trim()) {
                        e.preventDefault();
                        void guardarClaveSttActual();
                      }
                    }}
                    placeholder={
                      !esNativo && tieneBovedaStt
                        ? `Guardada cifrada (${infoBovedaStt?.enmascarada || "••••"}) — pega otra para reemplazar`
                        : sttMeta.placeholder
                    }
                    aria-label={
                      esNativo
                        ? "Motor nativo sin clave API"
                        : `Clave API para ${sttMeta.nombre}`
                    }
                  />
                  {!esNativo && borradorClaveStt.trim() ? (
                    <button
                      type="button"
                      className={estilos.restablecerBtn}
                      disabled={guardandoClaveStt}
                      onClick={() => void guardarClaveSttActual()}
                    >
                      {guardandoClaveStt ? "Guardando…" : "Guardar"}
                    </button>
                  ) : null}
                  {!esNativo ? (
                    <button
                      type="button"
                      className={estilos.restablecerBtn}
                      onClick={() => setMostrarClaveStt((v) => !v)}
                    >
                      {mostrarClaveStt ? "Ocultar" : "Mostrar"}
                    </button>
                  ) : null}
                  {!esNativo && tieneBovedaStt ? (
                    <button
                      type="button"
                      className={estilos.restablecerBtn}
                      onClick={async () => {
                        try {
                          await eliminarClaveBoveda("stt", sttMeta.id as ProveedorSttConClave);
                          setBorradorClaveStt("");
                          await recargarBoveda();
                          notificarCambioStt();
                          avisar("Clave de voz eliminada de la bóveda (usará respaldo nativo).");
                        } catch (e: unknown) {
                          avisar(e instanceof Error ? e.message : "No se pudo eliminar la clave.");
                        }
                      }}
                    >
                      Borrar
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <p className={estilos.hotkeyDesc}>
              {sttMeta.descripcion}
              {!esNativo && !tieneBovedaStt
                ? " Mientras no guardes una clave, Iris seguirá usando el motor nativo local automáticamente."
                : ""}
            </p>
          </section>
        );
      })(),
    },

    // ───────────── VOZ Y AUDIO ─────────────
    {
      id: "voz-salida",
      tab: "voz",
      tabNombre: "Voz y audio",
      palabras:
        "voz salida lectura neural bilingue ingles espanol ava andrew salome gonzalo velocidad probar",
      contenido: (
        <section className={estilos.tarjeta}>
          <div className={estilos.tarjetaCabecera}>
            <div>
              <h2 className={estilos.nombre}>
                Voz de lectura (Bilingüe ES+EN y neurales)
              </h2>
              <p className={estilos.detalle}>
                Se usa en Loto, Traducir, Atajos y Videollamadas. Las voces
                bilingües leen natural tanto español como nombres de apps en
                inglés.
              </p>
            </div>
          </div>

          <div className={estilos.virtualCuerpo}>
            <div className={estilos.virtualFilaSelect}>
              <div className={estilos.virtualSelectCol}>
                <label
                  htmlFor="selector-voz-natural"
                  className={estilos.virtualEtiqueta}
                >
                  Voz activa
                </label>
                <SelectIris
                  id="selector-voz-natural"
                  ariaLabel="Voz activa"
                  valor={vozSalida}
                  opciones={VOCES_SALIDA.map((v) => ({
                    valor: v.id,
                    etiqueta: v.nombre,
                    detalle: v.detalle,
                  }))}
                  onChange={(v) => setVozSalida(v)}
                />
              </div>
              <Boton
                variante="contorno"
                compacto
                icono="volumen"
                disabled={probandoVoz}
                onClick={() => {
                  setProbandoVoz(true);
                  void probarVozSalida(vozSalida, velocidadVoz)
                    .then(() => {
                      const info = VOCES_SALIDA.find((v) => v.id === vozSalida);
                      avisar(
                        `Reproduciendo muestra con «${info?.nombre ?? vozSalida}».`,
                      );
                    })
                    .catch((e: unknown) =>
                      avisar(
                        e instanceof Error
                          ? e.message
                          : "No se pudo reproducir la voz de prueba.",
                      ),
                    )
                    .finally(() => setProbandoVoz(false));
                }}
              >
                {probandoVoz ? "Sonando…" : "Probar voz"}
              </Boton>
            </div>

            <div className={estilos.virtualSelectCol}>
              <span className={estilos.virtualEtiqueta}>
                Velocidad de lectura
              </span>
              <div
                className={estilos.nivelesRuido}
                role="radiogroup"
                aria-label="Velocidad de lectura"
              >
                {VELOCIDADES_VOZ.map((vel) => (
                  <button
                    key={vel.id}
                    type="button"
                    role="radio"
                    aria-checked={velocidadVoz === vel.id}
                    className={[
                      estilos.nivelBtn,
                      velocidadVoz === vel.id ? estilos.nivelBtnActivo : "",
                    ].join(" ")}
                    onClick={() => setVelocidadVoz(vel.id)}
                  >
                    {vel.etiqueta}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      ),
    },
    {
      id: "filtro-ruido",
      tab: "voz",
      tabNombre: "Voz y audio",
      palabras:
        "ruido externo filtro microfono ambiente ventilador eco suave medio fuerte",
      contenido: (
        <section className={estilos.tarjeta}>
          <div className={estilos.tarjetaCabecera}>
            <div>
              <h2 className={estilos.nombre}>Quitar ruido externo</h2>
              <p className={estilos.detalle}>
                Filtra ruido de fondo, ventiladores y voces lejanas para mejorar
                el reconocimiento de voz.
              </p>
            </div>
            <Interruptor
              activo={filtrarRuido}
              onChange={alternarFiltrarRuido}
              etiqueta="Quitar ruido externo"
            />
          </div>
          {filtrarRuido ? (
            <div
              className={estilos.nivelesRuido}
              role="radiogroup"
              aria-label="Intensidad del filtro de ruido"
            >
              {NIVELES_RUIDO.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  role="radio"
                  aria-checked={nivelFiltroRuido === n.id}
                  className={[
                    estilos.nivelBtn,
                    nivelFiltroRuido === n.id ? estilos.nivelBtnActivo : "",
                  ].join(" ")}
                  onClick={() => setNivelFiltroRuido(n.id)}
                >
                  {n.etiqueta}
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ),
    },
    {
      id: "micro-virtual",
      tab: "voz",
      tabNombre: "Voz y audio",
      palabras:
        "microfono virtual videollamada google meet teams zoom vb-cable cable audio parlantes",
      contenido: (
        <section className={estilos.tarjeta} id="videollamada">
          <div className={estilos.tarjetaCabecera}>
            <div>
              <h2 className={estilos.nombre}>
                Micrófono virtual (Meet / Teams / Zoom)
              </h2>
              <p className={estilos.detalle}>
                Envía la voz traducida de tus señas a un cable de audio virtual
                (VB-CABLE) para que te escuchen en videollamadas.
              </p>
            </div>
            <Interruptor
              activo={modoVideollamada}
              onChange={alternarVideollamada}
              etiqueta="Activar modo videollamada"
            />
          </div>

          {!soportaSink ? (
            <p className={estilos.avisoVirtual}>
              Este navegador no permite elegir una salida de audio específica.
              Usa la app de escritorio o Edge/Chrome.
            </p>
          ) : (
            <div className={estilos.virtualCuerpo}>
              <div className={estilos.virtualFilaSelect}>
                <div className={estilos.virtualSelectCol}>
                  <label
                    htmlFor="salida-videollamada"
                    className={estilos.virtualEtiqueta}
                  >
                    Dispositivo de salida
                  </label>
                  <SelectIris
                    id="salida-videollamada"
                    ariaLabel="Dispositivo de salida de videollamada"
                    valor={salidaVideollamadaId}
                    opciones={
                      salidasAudio.length === 0
                        ? [
                            {
                              valor: "",
                              etiqueta:
                                "Sin dispositivos detectados — pulsa Recargar",
                            },
                          ]
                        : salidasAudio.map((d) => ({
                            valor: d.id,
                            etiqueta: d.esCableVirtual
                              ? `${d.etiqueta} (Cable virtual)`
                              : d.etiqueta,
                          }))
                    }
                    onChange={(idElegido) => {
                      const elegido = salidasAudio.find(
                        (d) => d.id === idElegido,
                      );
                      if (elegido)
                        elegirSalidaVideollamada(elegido.id, elegido.etiqueta);
                    }}
                  />
                </div>
                <button
                  type="button"
                  className={estilos.restablecerBtn}
                  disabled={cargandoSalidas}
                  onClick={() => void cargarSalidas(true)}
                >
                  {cargandoSalidas ? "Buscando…" : "Recargar"}
                </button>
              </div>

              {hayCableVirtual ? (
                <div className={estilos.virtualEstadoOk}>
                  <Icon nombre="volumen" tamano={15} />
                  <span>
                    Cable virtual detectado. Elige <strong>CABLE Input</strong>{" "}
                    aquí y <strong>CABLE Output</strong> en Google Meet o Teams.
                  </span>
                </div>
              ) : (
                <div className={estilos.virtualGuia}>
                  <p>
                    Instala{" "}
                    <a
                      href="https://vb-audio.com/Cable/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={estilos.virtualEnlace}
                    >
                      VB-CABLE (vb-audio.com)
                    </a>{" "}
                    y pulsa <strong>Recargar</strong>.
                  </p>
                </div>
              )}

              <div className={estilos.filasInternas}>
                <div className={estilos.filaInterna}>
                  <div className={estilos.hotkeyTextos}>
                    <span className={estilos.hotkeyEtiqueta}>
                      Escuchar también en mis parlantes
                    </span>
                    <span className={estilos.hotkeyDesc}>
                      Reproduce copia local mientras hablas en la llamada.
                    </span>
                  </div>
                  <Interruptor
                    activo={escucharEnParlantes}
                    onChange={setEscucharEnParlantes}
                    etiqueta="Escuchar en parlantes"
                  />
                </div>
                <div className={estilos.filaInterna}>
                  <div className={estilos.hotkeyTextos}>
                    <span className={estilos.hotkeyEtiqueta}>
                      Hablar automáticamente al traducir
                    </span>
                    <span className={estilos.hotkeyDesc}>
                      Lee cada frase traducida sin pulsar el botón.
                    </span>
                  </div>
                  <Interruptor
                    activo={autoHablarVideollamada}
                    onChange={setAutoHablarVideollamada}
                    etiqueta="Hablar automáticamente"
                  />
                </div>
              </div>

              <div className={estilos.virtualAcciones}>
                <Boton
                  variante="contorno"
                  compacto
                  icono="volumen"
                  disabled={probandoVirtual || salidasAudio.length === 0}
                  onClick={() => void probarMicroVirtual()}
                >
                  {probandoVirtual ? "Enviando…" : "Probar micrófono virtual"}
                </Boton>
              </div>
            </div>
          )}
        </section>
      ),
    },

    // ───────────── CÁMARA ─────────────
    {
      id: "camara-fisica",
      tab: "camara",
      tabNombre: "Cámara",
      palabras: "camara webcam dispositivo video manos seleccion",
      contenido: (
        <section className={estilos.tarjeta}>
          <div className={estilos.tarjetaCabecera}>
            <div>
              <h2 className={estilos.nombre}>Cámara principal</h2>
              <p className={estilos.detalle}>
                {etiquetasCamaras.length > 0
                  ? "Cámara utilizada para reconocer señas. El video nunca se guarda."
                  : estado === "negada"
                    ? "Permiso de cámara bloqueado. Actívalo y abre Traducir."
                    : "Abre Traducir o Registrar seña una vez para detectar tus cámaras."}
              </p>
            </div>
            {etiquetasCamaras.length > 0 ? (
              <div className={estilos.control}>
                <Selector
                  etiqueta="Cámara"
                  caja
                  opciones={etiquetasCamaras}
                  valor={camaraActual}
                  onChange={(valor) => {
                    const encontrada = dispositivos.find(
                      (d) => d.etiqueta === valor,
                    );
                    if (encontrada) elegir(encontrada.id);
                  }}
                />
              </div>
            ) : null}
          </div>
        </section>
      ),
    },
    {
      id: "camara-virtual",
      tab: "camara",
      tabNombre: "Cámara",
      palabras:
        "camara virtual obs subtitulos videollamada meet teams zoom fluidez resolucion puntos",
      contenido: (
        <section className={estilos.tarjeta} id="camara-virtual">
          <div className={estilos.tarjetaCabecera}>
            <div>
              <h2 className={estilos.nombre}>Cámara virtual con subtítulos</h2>
              <p className={estilos.detalle}>
                Comparte tu cámara hacia Google Meet, Teams o Zoom con
                subtítulos en tiempo real.
              </p>
            </div>
            <Interruptor
              activo={camaraVirtualActiva}
              onChange={(v) => {
                setCamaraVirtualActiva(v);
                avisar(
                  v
                    ? "Cámara virtual lista al abrir Traducir."
                    : "Cámara virtual desactivada.",
                );
              }}
              etiqueta="Activar cámara virtual"
            />
          </div>

          <div className={estilos.virtualCuerpo}>
            {estadoCamVirtual?.disponible ? (
              <div className={estilos.virtualEstadoOk}>
                <Icon nombre="ventana" tamano={15} />
                <span>
                  Driver listo:{" "}
                  <strong>
                    {estadoCamVirtual.driver_detectado ||
                      estadoCamVirtual.dispositivo}
                  </strong>
                  .
                </span>
              </div>
            ) : (
              <div className={estilos.virtualGuia}>
                <p>
                  Instala{" "}
                  <a
                    href="https://obsproject.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className={estilos.virtualEnlace}
                  >
                    OBS Studio
                  </a>{" "}
                  para registrar <code>OBS Virtual Camera</code> y pulsa{" "}
                  <strong>Recargar</strong>.
                </p>
              </div>
            )}

            <div className={estilos.filasInternas}>
              <div className={estilos.filaInterna}>
                <div className={estilos.hotkeyTextos}>
                  <span className={estilos.hotkeyEtiqueta}>
                    Mostrar subtítulos en el video
                  </span>
                  <span className={estilos.hotkeyDesc}>
                    Frase traducida y señas visibles en la parte inferior.
                  </span>
                </div>
                <Interruptor
                  activo={camaraVirtualSubtitulos}
                  onChange={setCamaraVirtualSubtitulos}
                  etiqueta="Subtítulos"
                />
              </div>
              <div className={estilos.filaInterna}>
                <div className={estilos.hotkeyTextos}>
                  <span className={estilos.hotkeyEtiqueta}>
                    Mostrar puntos en las manos
                  </span>
                  <span className={estilos.hotkeyDesc}>
                    Superpone el seguimiento verde sobre tus manos.
                  </span>
                </div>
                <Interruptor
                  activo={camaraVirtualPuntos}
                  onChange={setCamaraVirtualPuntos}
                  etiqueta="Puntos"
                />
              </div>
            </div>

            <div className={estilos.virtualFilaSelect}>
              <div
                className={estilos.nivelesRuido}
                role="radiogroup"
                aria-label="Fluidez"
              >
                {(["fluida", "balanceada", "hd"] as CalidadCamaraVirtual[]).map(
                  (id) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={camaraVirtualCalidad === id}
                      className={[
                        estilos.nivelBtn,
                        camaraVirtualCalidad === id
                          ? estilos.nivelBtnActivo
                          : "",
                      ].join(" ")}
                      onClick={() => setCamaraVirtualCalidad(id)}
                    >
                      {PERFILES_CAMARA_VIRTUAL[id].nombre}
                    </button>
                  ),
                )}
              </div>
              <button
                type="button"
                className={estilos.restablecerBtn}
                disabled={cargandoCamVirtual}
                onClick={() => void cargarEstadoCamVirtual()}
              >
                {cargandoCamVirtual ? "Comprobando…" : "Recargar"}
              </button>
            </div>
          </div>
        </section>
      ),
    },
    {
      id: "filtros-camara",
      tab: "camara",
      tabNombre: "Cámara",
      palabras:
        "filtros camara iluminacion brillo contraste saturacion poca luz estudio natural",
      contenido: (
        <section className={estilos.tarjeta} id="filtros-camara">
          <div className={estilos.tarjetaCabecera}>
            <div>
              <h2 className={estilos.nombre}>Filtros de iluminación y color</h2>
              <p className={estilos.detalle}>
                Mejora la detección de manos en habitaciones oscuras o con
                contraluz.
              </p>
            </div>
            <button
              type="button"
              className={estilos.restablecerBtn}
              onClick={() => {
                restablecerFiltrosCamara();
                avisar("Filtros restablecidos a Natural.");
              }}
            >
              Restablecer
            </button>
          </div>

          <div
            className={estilos.presetsGrid}
            role="radiogroup"
            aria-label="Preset de iluminación"
          >
            {PRESETS_CAMARA.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={filtrosCamara.preset === p.id}
                className={[
                  estilos.presetTarjeta,
                  filtrosCamara.preset === p.id
                    ? estilos.presetTarjetaActiva
                    : "",
                ].join(" ")}
                onClick={() => aplicarPresetCamara(p.id)}
              >
                <span className={estilos.presetNombre}>{p.nombre}</span>
                <span className={estilos.presetDesc}>{p.descripcion}</span>
              </button>
            ))}
          </div>

          <div className={estilos.slidersCamara}>
            <div className={estilos.sliderFila}>
              <label htmlFor="filtro-camara-brillo" className={estilos.sliderCabecera}>
                <span>Brillo</span>
                <span className={estilos.sliderValor}>
                  {filtrosCamara.brillo}%
                </span>
              </label>
              <input
                id="filtro-camara-brillo"
                type="range"
                min={70}
                max={160}
                step={2}
                className={estilos.sliderInput}
                value={filtrosCamara.brillo}
                onChange={(e) =>
                  actualizarFiltroCamara("brillo", Number(e.target.value))
                }
              />
            </div>
            <div className={estilos.sliderFila}>
              <label htmlFor="filtro-camara-contraste" className={estilos.sliderCabecera}>
                <span>Contraste</span>
                <span className={estilos.sliderValor}>
                  {filtrosCamara.contraste}%
                </span>
              </label>
              <input
                id="filtro-camara-contraste"
                type="range"
                min={80}
                max={150}
                step={2}
                className={estilos.sliderInput}
                value={filtrosCamara.contraste}
                onChange={(e) =>
                  actualizarFiltroCamara("contraste", Number(e.target.value))
                }
              />
            </div>
            <div className={estilos.sliderFila}>
              <label htmlFor="filtro-camara-saturacion" className={estilos.sliderCabecera}>
                <span>Saturación</span>
                <span className={estilos.sliderValor}>
                  {filtrosCamara.saturacion}%
                </span>
              </label>
              <input
                id="filtro-camara-saturacion"
                type="range"
                min={70}
                max={150}
                step={2}
                className={estilos.sliderInput}
                value={filtrosCamara.saturacion}
                onChange={(e) =>
                  actualizarFiltroCamara("saturacion", Number(e.target.value))
                }
              />
            </div>
          </div>
        </section>
      ),
    },

    // ───────────── CONEXIONES MCP ─────────────
    {
      id: "servidores-mcp",
      tab: "mcp",
      tabNombre: "Conexiones MCP",
      palabras:
        "mcp servidores herramientas externas playwright archivos fetch http stdio conectar",
      contenido: (
        <div className={estilos.mcpColumna}>
          <form
            className={estilos.tarjeta}
            onSubmit={(e) => void guardarNuevoMcp(e)}
          >
            <div className={estilos.tarjetaCabecera}>
              <div>
                <h2 className={estilos.nombre}>Conectar servidor MCP</h2>
                <p className={estilos.detalle}>
                  Añade herramientas externas para que Loto y tus Flujos puedan
                  usarlas automáticamente.
                </p>
              </div>
            </div>

            <div className={estilos.chipsMcp}>
              {PLANTILLAS_MCP.map((pl) => (
                <button
                  key={pl.etiqueta}
                  type="button"
                  className={estilos.restablecerBtn}
                  onClick={() => {
                    setMcpNombre(pl.nombre);
                    setMcpTransporte(pl.transporte);
                    setMcpComando(pl.comando);
                    setMcpArgs(pl.argumentos);
                    setMcpUrl(pl.url);
                  }}
                >
                  + {pl.etiqueta}
                </button>
              ))}
            </div>

            <div className={estilos.gridMcp}>
              <label className={estilos.mcpCampo}>
                <span className={estilos.virtualEtiqueta}>Nombre</span>
                <input
                  className={estilos.mcpInput}
                  value={mcpNombre}
                  onChange={(e) => setMcpNombre(e.target.value)}
                  placeholder="Ej.: Archivos, Playwright…"
                />
              </label>
              <div className={estilos.mcpCampo}>
                <span className={estilos.virtualEtiqueta}>
                  Tipo de conexión
                </span>
                <SelectIris
                  ariaLabel="Tipo de conexión MCP"
                  valor={mcpTransporte}
                  opciones={[
                    { valor: "stdio", etiqueta: "Local (npx / uvx / python)" },
                    { valor: "http", etiqueta: "Remoto (HTTP / SSE)" },
                  ]}
                  onChange={(v) => setMcpTransporte(v as "stdio" | "http")}
                />
              </div>
              {mcpTransporte === "stdio" ? (
                <>
                  <label className={estilos.mcpCampo}>
                    <span className={estilos.virtualEtiqueta}>Comando</span>
                    <input
                      className={estilos.mcpInput}
                      value={mcpComando}
                      onChange={(e) => setMcpComando(e.target.value)}
                      placeholder="npx, uvx…"
                    />
                  </label>
                  <label className={estilos.mcpCampo}>
                    <span className={estilos.virtualEtiqueta}>Argumentos</span>
                    <input
                      className={estilos.mcpInput}
                      value={mcpArgs}
                      onChange={(e) => setMcpArgs(e.target.value)}
                      placeholder="-y @playwright/mcp@latest"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className={estilos.mcpCampo}>
                    <span className={estilos.virtualEtiqueta}>URL</span>
                    <input
                      className={estilos.mcpInput}
                      value={mcpUrl}
                      onChange={(e) => setMcpUrl(e.target.value)}
                      placeholder="https://mi-servidor.com/mcp"
                    />
                  </label>
                  <label className={estilos.mcpCampo}>
                    <span className={estilos.virtualEtiqueta}>
                      Cabeceras (opcional)
                    </span>
                    <input
                      className={estilos.mcpInput}
                      value={mcpCabeceras}
                      onChange={(e) => setMcpCabeceras(e.target.value)}
                      placeholder="Authorization: Bearer …"
                    />
                  </label>
                </>
              )}
            </div>

            <div className={estilos.mcpPieForm}>
              <Boton
                variante="acento"
                compacto
                type="submit"
                disabled={guardandoMcp}
              >
                {guardandoMcp ? "Guardando…" : "Guardar conexión"}
              </Boton>
            </div>
          </form>

          {cargandoMcp && servidoresMcp.length === 0 ? (
            <p className={estilos.detalle}>Cargando conexiones…</p>
          ) : servidoresMcp.length === 0 ? (
            <section className={estilos.tarjeta}>
              <p className={estilos.detalle}>
                Todavía no hay servidores MCP guardados. Usa una plantilla
                arriba para agregar el primero.
              </p>
            </section>
          ) : (
            servidoresMcp.map((srv) => (
              <section key={srv.id} className={estilos.tarjeta}>
                <div className={estilos.tarjetaCabecera}>
                  <div>
                    <h3 className={estilos.nombre}>{srv.nombre}</h3>
                    <p className={estilos.detalle}>
                      {srv.transporte === "stdio"
                        ? `${srv.comando} ${srv.argumentos.join(" ")}`
                        : srv.url}
                    </p>
                  </div>
                  <div className={estilos.accionesMcp}>
                    <Interruptor
                      activo={srv.activo}
                      onChange={(v) => void alternarServidorActivo(srv, v)}
                      etiqueta={`Activar ${srv.nombre}`}
                    />
                    <Boton
                      variante="contorno"
                      compacto
                      onClick={() => void descubrirTools(srv)}
                      disabled={descubriendoId === srv.id}
                    >
                      {descubriendoId === srv.id ? "Conectando…" : "Descubrir"}
                    </Boton>
                    <Boton
                      variante="fantasma"
                      compacto
                      onClick={() => void borrarServidor(srv)}
                    >
                      Eliminar
                    </Boton>
                  </div>
                </div>
                {srv.herramientas.length > 0 ? (
                  <div className={estilos.chipsMcp}>
                    {srv.herramientas.map((t) => (
                      <button
                        key={t.nombre}
                        type="button"
                        className={estilos.restablecerBtn}
                        title={t.descripcion || t.nombre}
                        onClick={() => {
                          setPruebaTool({
                            servidorId: srv.id,
                            herramienta: t.nombre,
                          });
                          setPruebaArgs("{}");
                          setPruebaResultado("");
                        }}
                      >
                        {t.nombre}
                      </button>
                    ))}
                  </div>
                ) : null}
              </section>
            ))
          )}

          {pruebaTool ? (
            <section className={estilos.tarjeta}>
              <div className={estilos.tarjetaCabecera}>
                <h3 className={estilos.nombre}>
                  Probar herramienta: {pruebaTool.herramienta}
                </h3>
                <Boton
                  variante="fantasma"
                  compacto
                  onClick={() => setPruebaTool(null)}
                >
                  Cerrar
                </Boton>
              </div>
              <textarea
                className={estilos.areaMcp}
                rows={3}
                spellCheck={false}
                value={pruebaArgs}
                onChange={(e) => setPruebaArgs(e.target.value)}
              />
              <div className={estilos.virtualAcciones}>
                <Boton
                  variante="acento"
                  compacto
                  onClick={() => void correrPruebaTool()}
                  disabled={probandoTool}
                >
                  {probandoTool ? "Ejecutando…" : "Ejecutar prueba"}
                </Boton>
              </div>
              {pruebaResultado ? (
                <pre className={estilos.preMcp}>{pruebaResultado}</pre>
              ) : null}
            </section>
          ) : null}
        </div>
      ),
    },
  ];

  const consultaNorm = normalizarTextoBusqueda(busqueda.trim());
  const bloquesVisibles = consultaNorm
    ? bloques.filter((b) =>
        normalizarTextoBusqueda(`${b.tabNombre} ${b.palabras}`).includes(
          consultaNorm,
        ),
      )
    : bloques.filter((b) => b.tab === tabActiva);

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="Preferencias de Iris"
        titulo="Ajustes"
        acciones={
          <label className={estilos.buscadorGlobal}>
            <Icon nombre="buscar" tamano={15} />
            <input
              type="search"
              className={estilos.buscadorInput}
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar ajustes (claves API, voz, cámara, teclas, Loto…)"
              aria-label="Buscar ajustes"
            />
            {busqueda ? (
              <button
                type="button"
                className={estilos.buscadorLimpiar}
                onClick={() => setBusqueda("")}
                aria-label="Limpiar búsqueda"
              >
                ×
              </button>
            ) : null}
          </label>
        }
      />

      {/* ---------- Barra de pestañas ---------- */}
      <div
        className={estilos.tabsBarra}
        role="tablist"
        aria-label="Secciones de ajustes"
      >
        {TABS_AJUSTES.map((t) => {
          const activa = !consultaNorm && tabActiva === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activa}
              className={[
                estilos.tabBtn,
                activa ? estilos.tabBtnActiva : "",
              ].join(" ")}
              onClick={() => seleccionarTab(t.id)}
            >
              <Icon nombre={t.icono} tamano={15} />
              <span>{t.nombre}</span>
            </button>
          );
        })}
      </div>

      {/* ---------- Contenido filtrado o de la pestaña activa ---------- */}
      <div className={estilos.contenidoAjustes}>
        {bloquesVisibles.length === 0 ? (
          <section className={estilos.tarjeta}>
            <p className={estilos.detalle}>
              No encontré ningún ajuste que coincida con «{busqueda}».
            </p>
          </section>
        ) : (
          bloquesVisibles.map((b) => (
            <div key={b.id} className={estilos.bloqueWrapper}>
              {consultaNorm ? (
                <span className={estilos.etiquetaSeccion}>{b.tabNombre}</span>
              ) : null}
              {b.contenido}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
