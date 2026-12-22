// Estado global de Pulso: lectura de pantalla + lectura de voz offline + atajo global de teclado + píldora superior animada.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { detenerAgente, urlWebSocketAgente } from "../api/client";
import { guardarConfigAgente, leerConfigAgente, type ConfigAgenteLocal } from "../lib/agenteConfig";
import {
  actualizarPildoraPulsoWindows,
  configurarAtajoPulsoWindows,
  confirmarFlotanteEscritorio,
  esAppEscritorio,
  leerEventosPulsoWindows,
  mostrarTextoFlotanteEscritorio,
} from "../lib/escritorio";
import { iniciarEscuchaVosk, type SesionVosk } from "../lib/voskVoz";
import { configurarVozSalida, estaHablandoSistema, hablar } from "../speech/speak";
import { useAppState } from "./AppState";

function resumirErrorModelo(crudo: string): string {
  const t = crudo.trim();
  const bajo = t.toLowerCase();
  if (bajo.includes("429") || bajo.includes("resource_exhausted") || bajo.includes("quota") || bajo.includes("rate limit")) {
    return "Límite de cuota alcanzado en el modelo elegido. Prueba con Gemini 3.5 Flash-Lite, otro proveedor o Ollama local.";
  }
  if (bajo.includes("401") || bajo.includes("403") || bajo.includes("api_key_invalid") || bajo.includes("invalid api key") || bajo.includes("unauthorized")) {
    return "La API Key no es válida o no tiene permisos para este modelo. Revisa tu clave.";
  }
  if (bajo.includes("404") || bajo.includes("not found") || bajo.includes("not_found")) {
    return "El modelo elegido no está disponible en tu cuenta. Pulsa «Actualizar API» y selecciona uno de tu lista.";
  }
  if (bajo.includes("11434") || bajo.includes("connection refused") || bajo.includes("connecterror")) {
    return "No se pudo conectar con Ollama local (puerto 11434). Verifica que Ollama esté abierto y el modelo descargado.";
  }
  if (bajo.includes("falta la api key")) {
    return t;
  }
  return t.length > 220 ? `${t.slice(0, 220)}…` : t || "El modelo devolvió un error al procesar la solicitud.";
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

export type FasePulso = "inactivo" | "escuchando" | "procesando" | "confirmar" | "error";

export interface EventoPulso {
  id: string;
  tipo: "pensando" | "pensamiento" | "captura" | "herramienta" | "resultado" | "respuesta" | "error" | "detenido";
  titulo: string;
  texto?: string;
  imagenB64?: string | null;
}

export interface ConfirmacionPulso {
  nombre: string;
  argumentos: Record<string, unknown>;
}

export interface TurnoConversacion {
  id: string;
  rol: "user" | "assistant";
  texto: string;
  hora: string;
}

const MAX_MENSAJES_CONTEXTO = 12; // 6 tareas (usuario + Loto)

function horaActualCorta(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

interface PulsoContextValor {
  config: ConfigAgenteLocal;
  actualizarConfig: (parcial: Partial<ConfigAgenteLocal>) => void;
  activo: boolean;
  fase: FasePulso;
  detalleFase: string;
  textoUsuario: string;
  ejecutando: boolean;
  eventos: EventoPulso[];
  conversacion: TurnoConversacion[];
  limpiarConversacion: () => void;
  confirmacion: ConfirmacionPulso | null;
  ultimoError: string | null;
  limpiarError: () => void;
  activarPulso: () => void;
  desactivarPulso: () => void;
  alternarPulso: () => void;
  enviarOrden: (texto: string) => void;
  pararEjecucion: () => Promise<void>;
  responderConfirmacion: (aprobar: boolean) => void;
  limpiarEventos: () => void;
}

const PulsoContext = createContext<PulsoContextValor | null>(null);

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

export function PulsoProvider({ children }: { children: ReactNode }) {
  const { avisar, filtrarRuido, nivelFiltroRuido, vozSalida, velocidadVoz } = useAppState();
  const [config, setConfig] = useState<ConfigAgenteLocal>(leerConfigAgente);
  const [activo, setActivo] = useState(false);
  const [ejecutando, setEjecutando] = useState(false);
  const [fase, setFase] = useState<FasePulso>("inactivo");
  const [detalleFase, setDetalleFase] = useState("");
  const [textoUsuario, setTextoUsuario] = useState("");
  const [eventos, setEventos] = useState<EventoPulso[]>([]);
  const [conversacion, setConversacion] = useState<TurnoConversacion[]>([]);
  const [confirmacion, setConfirmacion] = useState<ConfirmacionPulso | null>(null);
  const [ultimoError, setUltimoError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const sesionVoskRef = useRef<SesionVosk | null>(null);
  const activoRef = useRef(activo);
  const ejecutandoRef = useRef(ejecutando);
  const configRef = useRef(config);
  const conversacionRef = useRef(conversacion);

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
    conversacionRef.current = conversacion;
  }, [conversacion]);

  const actualizarConfig = useCallback((parcial: Partial<ConfigAgenteLocal>) => {
    setConfig((prev) => {
      const siguiente = { ...prev, ...parcial };
      guardarConfigAgente(siguiente);
      return siguiente;
    });
  }, []);

  const agregarEvento = useCallback((ev: Omit<EventoPulso, "id">) => {
    setEventos((prev) => [
      ...prev.slice(-24),
      { ...ev, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
    ]);
  }, []);

  // Sincroniza el atajo global de Windows con Tauri cada vez que cambia.
  useEffect(() => {
    if (!esAppEscritorio()) return;
    void configurarAtajoPulsoWindows(config.atajoTecla);
  }, [config.atajoTecla]);

  // Sincroniza la píldora flotante nativa TopMost en Windows cuando cambia el estado de Loto.
  useEffect(() => {
    if (!esAppEscritorio()) return;
    const mostrar = activo || ejecutando;
    void actualizarPildoraPulsoWindows(mostrar, mostrar ? fase : "inactivo", detalleFase, textoUsuario);
  }, [activo, ejecutando, fase, detalleFase, textoUsuario]);

  const enviarOrden = useCallback(
    (ordenTexto: string) => {
      const texto = ordenTexto.trim();
      if (!texto || ejecutandoRef.current) return;

      const cfg = configRef.current;
      const historialPrevio = conversacionRef.current
        .slice(-MAX_MENSAJES_CONTEXTO)
        .map((t) => ({ rol: t.rol, texto: t.texto }));

      setConversacion((prev) => [
        ...prev.slice(-(MAX_MENSAJES_CONTEXTO - 1)),
        {
          id: `${Date.now()}-u`,
          rol: "user",
          texto,
          hora: horaActualCorta(),
        },
      ]);
      setConfirmacion(null);
      setUltimoError(null);
      setTextoUsuario(texto);
      setEjecutando(true);
      setFase("procesando");
      setDetalleFase("Pensando…");
      agregarEvento({ tipo: "pensando", titulo: `Orden: «${texto}»` });

      const ws = new WebSocket(urlWebSocketAgente());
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
            max_pasos: cfg.maxPasos,
            historial: historialPrevio,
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
            agregarEvento({
              tipo: "captura",
              titulo: `Pantalla · ${String(msg.ventana || "Escritorio")}`,
              imagenB64: typeof msg.imagen_b64 === "string" ? msg.imagen_b64 : null,
            });
          } else if (tipo === "pensando") {
            setFase("procesando");
            setDetalleFase("Pensando…");
          } else if (tipo === "pensamiento") {
            setFase("procesando");
            setDetalleFase("Pensando…");
            agregarEvento({ tipo: "pensamiento", titulo: "Razonamiento", texto: String(msg.texto ?? "") });
          } else if (tipo === "herramienta") {
            setFase("procesando");
            setDetalleFase(`Ejecutando ${String(msg.nombre ?? "acción")}…`);
            agregarEvento({
              tipo: "herramienta",
              titulo: `Acción: ${String(msg.nombre ?? "")}`,
              texto: JSON.stringify(msg.argumentos ?? {}, null, 2),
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
            setFase("confirmar");
            setDetalleFase(`Confirmar: ${nombreAcc}`);
            if (esAppEscritorio()) {
              const resumenArgs = JSON.stringify(argsAcc).slice(0, 90);
              void confirmarFlotanteEscritorio(
                `Loto · ${nombreAcc}`,
                resumenArgs && resumenArgs !== "{}" ? resumenArgs : "¿Ejecutar esta acción?",
                12,
              ).then((aprobar) => {
                setConfirmacion(null);
                setFase("procesando");
                setDetalleFase(aprobar ? "Ejecutando…" : "Cancelando…");
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ tipo: "confirmacion", aprobar }));
                }
              });
            } else {
              setConfirmacion({ nombre: nombreAcc, argumentos: argsAcc });
            }
          } else if (tipo === "resultado_herramienta") {
            setFase("procesando");
            setDetalleFase("Pensando…");
            agregarEvento({
              tipo: "resultado",
              titulo: `Resultado de ${String(msg.nombre ?? "")}`,
              texto: String(msg.resultado ?? ""),
              imagenB64: typeof msg.imagen_b64 === "string" ? msg.imagen_b64 : null,
            });
          } else if (tipo === "respuesta_final") {
            const respFinal = String(msg.texto ?? "").trim();
            agregarEvento({ tipo: "respuesta", titulo: "Loto respondió", texto: respFinal });
            if (respFinal) {
              setConversacion((prev) => [
                ...prev.slice(-(MAX_MENSAJES_CONTEXTO - 1)),
                {
                  id: `${Date.now()}-a`,
                  rol: "assistant",
                  texto: respFinal,
                  hora: horaActualCorta(),
                },
              ]);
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
            agregarEvento({ tipo: "detenido", titulo: "Detenido", texto: String(msg.mensaje ?? "") });
            volverAEstadoBase();
          } else if (tipo === "error") {
            const msgError = resumirErrorModelo(String(msg.mensaje ?? "Error desconocido"));
            setUltimoError(msgError);
            avisar(`Error en Loto: ${msgError}`);
            if (esAppEscritorio()) {
              void mostrarTextoFlotanteEscritorio("Loto · Error del modelo", msgError, 6000);
            }
            agregarEvento({ tipo: "error", titulo: "Error", texto: msgError });
            volverAEstadoBase();
          }
        } catch {
          /* ignorar */
        }
      };

      ws.onerror = () => {
        const msgError = "No se pudo conectar con el motor local (puerto 8001).";
        setUltimoError(msgError);
        avisar(msgError);
        if (esAppEscritorio()) {
          void mostrarTextoFlotanteEscritorio("Loto · Sin conexión", msgError, 5500);
        }
        agregarEvento({ tipo: "error", titulo: "Sin conexión", texto: msgError });
        volverAEstadoBase();
      };
      ws.onclose = () => {
        if (ejecutandoRef.current && !esperandoFinVoz) {
          volverAEstadoBase();
        }
      };
    },
    [agregarEvento, avisar, vozSalida, velocidadVoz],
  );

  const pararEjecucion = useCallback(async () => {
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
    avisar("Ejecución detenida.");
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
    sesionVoskRef.current?.detener();
    sesionVoskRef.current = null;
    setActivo(false);
    if (ejecutandoRef.current) {
      void pararEjecucion();
    } else {
      setFase("inactivo");
      setDetalleFase("");
    }
    avisar("Loto desactivado.");
  }, [avisar, pararEjecucion]);

  const activarPulso = useCallback(() => {
    setActivo(true);
    setFase("escuchando");
    setDetalleFase(configRef.current.lecturaVoz ? "Escuchando voz…" : "Loto activo");
    avisar(`Loto activado (${configRef.current.atajoTecla} para pausar).`);
  }, [avisar]);

  const alternarPulso = useCallback(() => {
    if (activoRef.current) {
      desactivarPulso();
    } else {
      activarPulso();
    }
  }, [activarPulso, desactivarPulso]);

  // Escucha de voz offline (Vosk) con ventana amplia: acumula frases con pausas breves y envía tras 2.3 s de silencio.
  useEffect(() => {
    if (!activo || !config.lecturaVoz) {
      sesionVoskRef.current?.detener();
      sesionVoskRef.current = null;
      return;
    }

    const PAUSA_ENVIO_VOZ_MS = 2300;
    let cancelado = false;
    let acumulado = "";
    let temporizadorEnvio: number | null = null;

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
        if (completo.length >= 3) {
          enviarOrden(completo);
        } else {
          setTextoUsuario("");
        }
      }, PAUSA_ENVIO_VOZ_MS);
    };

    void iniciarEscuchaVosk({
      filtrarRuido,
      nivelFiltroRuido,
      estaPausado: estaHablandoSistema,
      onParcial: (texto: string) => {
        if (cancelado || ejecutandoRef.current || estaHablandoSistema()) return;
        const p = texto.trim();
        if (!p) return;
        // El usuario sigue hablando: reinicia el tiempo de espera para no cortar la frase.
        limpiarTemporizador();
        const visible = acumulado ? `${acumulado} ${p}` : p;
        setTextoUsuario(visible);
        setDetalleFase("Escuchando…");
      },
      onFinal: (texto: string) => {
        if (cancelado || ejecutandoRef.current || estaHablandoSistema()) return;
        const limpio = texto.trim();
        if (limpio.length < 2) return;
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
      limpiarTemporizador();
      acumulado = "";
      sesionVoskRef.current?.detener();
      sesionVoskRef.current = null;
    };
  }, [activo, config.lecturaVoz, filtrarRuido, nivelFiltroRuido, enviarOrden, avisar]);

  // Escucha del atajo global de Windows (Tauri) + fallback de teclado en navegador + Esc de emergencia.
  useEffect(() => {
    const alTecla = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ejecutandoRef.current) {
        e.preventDefault();
        void pararEjecucion();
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
          if (eventosHk.includes("parar_loto") && ejecutandoRef.current) {
            void pararEjecucion();
          }
        });
      }, 140);
    }

    return () => {
      window.removeEventListener("keydown", alTecla);
      if (intervalo !== undefined) window.clearInterval(intervalo);
    };
  }, [alternarPulso, pararEjecucion]);

  // Limpieza al desmontar
  useEffect(() => {
    return () => {
      sesionVoskRef.current?.detener();
      wsRef.current?.close();
    };
  }, []);

  const limpiarEventos = useCallback(() => setEventos([]), []);
  const limpiarError = useCallback(() => setUltimoError(null), []);
  const limpiarConversacion = useCallback(() => {
    setConversacion([]);
    avisar("Contexto de conversación reiniciado.");
  }, [avisar]);

  return (
    <PulsoContext.Provider
      value={{
        config,
        actualizarConfig,
        activo,
        fase,
        detalleFase,
        textoUsuario,
        ejecutando,
        eventos,
        conversacion,
        limpiarConversacion,
        confirmacion,
        ultimoError,
        limpiarError,
        activarPulso,
        desactivarPulso,
        alternarPulso,
        enviarOrden,
        pararEjecucion,
        responderConfirmacion,
        limpiarEventos,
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
