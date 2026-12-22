// Cliente de escucha de voz para todo el sistema (/voz/escuchar): soporta motor nativo local (Moonshine/Vosk)
// o proveedores con API key configurados en Ajustes (Groq Whisper, Deepgram Nova-3, OpenAI).
// Incluye protección anti-eco y filtro de ruido externo (paso-banda 110–3800 Hz + puerta RMS).
import { subprotocolosWebSocketSesion, urlBase } from "../api/client";
import { obtenerTokenSesionEscritorio } from "./escritorio";
import { obtenerCredencialSttActiva, type ProveedorSttId } from "./sttConfig";

export type NivelFiltroRuido = "suave" | "medio" | "fuerte";

const UMBRALES_PUERTA_RMS: Record<NivelFiltroRuido, number> = {
  suave: 0.015,
  medio: 0.028,
  fuerte: 0.048,
};

/** Tiempo que la puerta permanece abierta tras bajar la voz para no cortar finales de palabra. */
const HOLD_PUERTA_MS = 380;

export interface OpcionesVosk {
  onListo?: (motor: string) => void;
  onParcial?: (texto: string) => void;
  onFinal?: (texto: string) => void;
  onNivel?: (nivel: number) => void;
  onError?: (mensaje: string) => void;
  /** Cuando devuelve true (ej. mientras el sistema habla), se mutea el envío a Vosk y se vacía su búfer. */
  estaPausado?: () => boolean;
  /** Activa el filtro paso-banda de voz y puerta de ruido contra sonido ambiente externo. */
  filtrarRuido?: boolean;
  nivelFiltroRuido?: NivelFiltroRuido;
}

export interface SesionVosk {
  detener: () => void;
  reiniciar: () => void;
  actualizarFiltroRuido: (activo: boolean, nivel: NivelFiltroRuido) => void;
}

function urlWebSocketVoz(proveedor: ProveedorSttId): string {
  const base = urlBase();
  const raiz = base.startsWith("https://")
    ? `${base.replace(/^https:/, "wss:")}/voz/escuchar`
    : `${base.replace(/^http:/, "ws:")}/voz/escuchar`;
  return proveedor === "local" ? raiz : `${raiz}?proveedor=${encodeURIComponent(proveedor)}`;
}

/** Convierte Float32 [-1, 1] a Int16 mono remuestreado a 16 000 Hz. */
function remuestrearA16kInt16(entrada: Float32Array, tasaOrigen: number): Int16Array {
  const tasaDestino = 16000;
  if (tasaOrigen === tasaDestino) {
    const out = new Int16Array(entrada.length);
    for (let i = 0; i < entrada.length; i += 1) {
      const s = Math.max(-1, Math.min(1, entrada[i]!));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const proporcion = tasaOrigen / tasaDestino;
  const largo = Math.max(1, Math.round(entrada.length / proporcion));
  const out = new Int16Array(largo);
  for (let i = 0; i < largo; i += 1) {
    const pos = i * proporcion;
    const idx = Math.floor(pos);
    const sig = Math.min(entrada.length - 1, idx + 1);
    const frac = pos - idx;
    const muestra = entrada[idx]! * (1 - frac) + entrada[sig]! * frac;
    const s = Math.max(-1, Math.min(1, muestra));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

export async function iniciarEscuchaVosk(opciones: OpcionesVosk): Promise<SesionVosk> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("No tenemos acceso al micrófono en este entorno.");
  }

  let filtroActivo = opciones.filtrarRuido ?? true;
  let nivelFiltro: NivelFiltroRuido = opciones.nivelFiltroRuido ?? "medio";

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch {
    throw new Error("Permiso de micrófono denegado o micrófono no encontrado.");
  }

  const credencialStt = obtenerCredencialSttActiva();
  const tokenSesion = await obtenerTokenSesionEscritorio();
  const subprotocolos = subprotocolosWebSocketSesion(tokenSesion);
  const ws = subprotocolos
    ? new WebSocket(urlWebSocketVoz(credencialStt.proveedor), subprotocolos)
    : new WebSocket(urlWebSocketVoz(credencialStt.proveedor));
  ws.binaryType = "arraybuffer";

  ws.onopen = () => {
    if (credencialStt.proveedor !== "local") {
      try {
        ws.send(
          JSON.stringify({
            accion: "configurar",
            proveedor: credencialStt.proveedor,
            api_key: credencialStt.apiKey,
          }),
        );
      } catch {
        /* ignorar */
      }
    }
  };

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === "suspended") {
    await ctx.resume().catch(() => undefined);
  }
  const fuente = ctx.createMediaStreamSource(stream);

  // Cadena DSP para limpiar ruido externo: elimina graves de ventilador/AC (<110 Hz) y agudos fuera de la voz (>3800 Hz).
  const filtroAlto = ctx.createBiquadFilter();
  filtroAlto.type = "highpass";
  filtroAlto.Q.value = 0.7;

  const filtroBajo = ctx.createBiquadFilter();
  filtroBajo.type = "lowpass";
  filtroBajo.Q.value = 0.7;

  const aplicarFrecuenciasFiltro = () => {
    const ahora = ctx.currentTime;
    filtroAlto.frequency.setValueAtTime(filtroActivo ? 110 : 10, ahora);
    filtroBajo.frequency.setValueAtTime(filtroActivo ? 3800 : Math.min(20000, ctx.sampleRate / 2 - 100), ahora);
  };
  aplicarFrecuenciasFiltro();

  const procesador = ctx.createScriptProcessor(4096, 1, 1);
  // Ganancia 0 para no generar eco en los parlantes mientras mantenemos activo el grafo de audio.
  const silencio = ctx.createGain();
  silencio.gain.value = 0;

  let detenido = false;
  let listo = false;
  let ultimoNivelEmitido = 0;
  let estabaPausado = false;
  let puertaAbiertaHasta = 0;
  let silencioPcmCache: Int16Array | null = null;

  const enviarReinicio = () => {
    if (ws.readyState === WebSocket.OPEN && listo) {
      try {
        ws.send(JSON.stringify({ accion: "reiniciar" }));
      } catch {
        /* ignorar */
      }
    }
  };

  const limpiar = () => {
    if (detenido) return;
    detenido = true;
    try {
      procesador.onaudioprocess = null;
      fuente.disconnect();
      filtroAlto.disconnect();
      filtroBajo.disconnect();
      procesador.disconnect();
      silencio.disconnect();
    } catch {
      /* ignorar */
    }
    void ctx.close().catch(() => undefined);
    stream.getTracks().forEach((t) => t.stop());
    try {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    } catch {
      /* ignorar */
    }
    opciones.onNivel?.(0);
  };

  ws.onmessage = (ev) => {
    if (detenido || typeof ev.data !== "string") return;
    try {
      const msg = JSON.parse(ev.data) as { tipo?: string; texto?: string; motor?: string; mensaje?: string };
      if (msg.tipo === "listo") {
        listo = true;
        opciones.onListo?.(msg.motor ?? "vosk-es");
        return;
      }
      if (msg.tipo === "error") {
        opciones.onError?.(msg.mensaje ?? "Error en el motor de voz offline.");
        limpiar();
        return;
      }
      // Si el sistema está hablando o en ventana anti-eco, descarta cualquier transcripción residual.
      if (opciones.estaPausado?.()) return;
      if (msg.tipo === "parcial" && msg.texto) {
        opciones.onParcial?.(msg.texto);
      } else if (msg.tipo === "final" && msg.texto) {
        opciones.onFinal?.(msg.texto);
      }
    } catch {
      /* ignorar paquete mal formado */
    }
  };

  ws.onerror = () => {
    if (!detenido) {
      opciones.onError?.("No se pudo conectar con el motor de voz offline del servidor.");
      limpiar();
    }
  };

  ws.onclose = () => {
    if (!detenido && !listo) {
      opciones.onError?.("El motor de voz offline cerró la conexión.");
    }
    limpiar();
  };

  procesador.onaudioprocess = (e) => {
    if (detenido) return;
    const ahora = performance.now();
    const pausado = opciones.estaPausado?.() ?? false;

    if (pausado) {
      if (!estabaPausado) {
        estabaPausado = true;
        enviarReinicio();
        opciones.onNivel?.(0);
      }
      return;
    }

    if (estabaPausado) {
      estabaPausado = false;
      puertaAbiertaHasta = 0;
      enviarReinicio();
    }

    const canal = e.inputBuffer.getChannelData(0);

    // Medición RMS normalizada para la puerta de ruido y el indicador visual de micrófono.
    let suma = 0;
    for (let i = 0; i < canal.length; i += 1) {
      const v = canal[i]!;
      suma += v * v;
    }
    const rms = Math.sqrt(suma / canal.length);

    let enviarVoz = true;
    if (filtroActivo) {
      const umbral = UMBRALES_PUERTA_RMS[nivelFiltro];
      if (rms >= umbral) {
        puertaAbiertaHasta = ahora + HOLD_PUERTA_MS;
      } else if (ahora > puertaAbiertaHasta) {
        enviarVoz = false;
      }
    }

    const nivel = enviarVoz ? Math.min(1, rms * 6.5) : 0;
    if (ahora - ultimoNivelEmitido > 70) {
      ultimoNivelEmitido = ahora;
      opciones.onNivel?.(nivel);
    }

    if (ws.readyState === WebSocket.OPEN && listo) {
      if (enviarVoz) {
        const pcm = remuestrearA16kInt16(canal, ctx.sampleRate);
        ws.send(pcm.buffer as ArrayBuffer);
      } else {
        // Envía silencio limpio para que Vosk cierre frases previas sin alucinar ruido ambiente.
        const largo16k = Math.max(1, Math.round((canal.length * 16000) / ctx.sampleRate));
        if (!silencioPcmCache || silencioPcmCache.length !== largo16k) {
          silencioPcmCache = new Int16Array(largo16k);
        }
        ws.send(silencioPcmCache.buffer as ArrayBuffer);
      }
    }
  };

  fuente.connect(filtroAlto);
  filtroAlto.connect(filtroBajo);
  filtroBajo.connect(procesador);
  procesador.connect(silencio);
  silencio.connect(ctx.destination);

  return {
    detener: limpiar,
    reiniciar: enviarReinicio,
    actualizarFiltroRuido: (activo, nivel) => {
      filtroActivo = activo;
      nivelFiltro = nivel;
      puertaAbiertaHasta = 0;
      aplicarFrecuenciasFiltro();
    },
  };
}
