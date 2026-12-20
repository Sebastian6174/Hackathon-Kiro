// Cliente de escucha de voz 100 % offline por micrófono usando el backend Vosk (/voz/escuchar).
// Captura audio PCM 16 kHz mono desde el navegador/WebView2, mide el nivel real del micrófono (RMS)
// y transmite los fragmentos por WebSocket para transcripción en tiempo real sin depender de Windows.
import { urlBase } from "../api/client";

export interface OpcionesVosk {
  onListo?: (motor: string) => void;
  onParcial?: (texto: string) => void;
  onFinal?: (texto: string) => void;
  onNivel?: (nivel: number) => void;
  onError?: (mensaje: string) => void;
}

export interface SesionVosk {
  detener: () => void;
}

function urlWebSocketVoz(): string {
  const base = urlBase();
  if (base.startsWith("https://")) return `${base.replace(/^https:/, "wss:")}/voz/escuchar`;
  return `${base.replace(/^http:/, "ws:")}/voz/escuchar`;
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

  const ws = new WebSocket(urlWebSocketVoz());
  ws.binaryType = "arraybuffer";

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === "suspended") {
    await ctx.resume().catch(() => undefined);
  }
  const fuente = ctx.createMediaStreamSource(stream);
  const procesador = ctx.createScriptProcessor(4096, 1, 1);
  // Ganancia 0 para no generar eco en los parlantes mientras mantenemos activo el grafo de audio.
  const silencio = ctx.createGain();
  silencio.gain.value = 0;

  let detenido = false;
  let listo = false;
  let ultimoNivelEmitido = 0;

  const limpiar = () => {
    if (detenido) return;
    detenido = true;
    try {
      procesador.onaudioprocess = null;
      fuente.disconnect();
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
      } else if (msg.tipo === "parcial" && msg.texto) {
        opciones.onParcial?.(msg.texto);
      } else if (msg.tipo === "final" && msg.texto) {
        opciones.onFinal?.(msg.texto);
      } else if (msg.tipo === "error") {
        opciones.onError?.(msg.mensaje ?? "Error en el motor de voz offline.");
        limpiar();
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
    const canal = e.inputBuffer.getChannelData(0);

    // Medición RMS normalizada para el indicador visual de micrófono.
    let suma = 0;
    for (let i = 0; i < canal.length; i += 1) {
      const v = canal[i]!;
      suma += v * v;
    }
    const rms = Math.sqrt(suma / canal.length);
    const nivel = Math.min(1, rms * 6.5);
    const ahora = performance.now();
    if (ahora - ultimoNivelEmitido > 70) {
      ultimoNivelEmitido = ahora;
      opciones.onNivel?.(nivel);
    }

    if (ws.readyState === WebSocket.OPEN && listo) {
      const pcm = remuestrearA16kInt16(canal, ctx.sampleRate);
      ws.send(pcm.buffer as ArrayBuffer);
    }
  };

  fuente.connect(procesador);
  procesador.connect(silencio);
  silencio.connect(ctx.destination);

  return { detener: limpiar };
}
