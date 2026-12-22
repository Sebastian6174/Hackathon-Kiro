// Cliente de Cámara Virtual de baja latencia:
// En Edge WebView2/Chrome usa MediaStreamTrackProcessor + Web Worker dedicado (0 % bloqueo con MediaPipe).
// Si el navegador no soporta MediaStreamTrackProcessor, cae automáticamente al compositor en hilo principal.
import { subprotocolosWebSocketSesion, urlBase } from "../api/client";
import { obtenerTokenSesionSincrono } from "./escritorio";
import type { Cuadro } from "../api/types";

export type CalidadCamaraVirtual = "fluida" | "balanceada" | "hd";

export interface PerfilCamaraVirtual {
  id: CalidadCamaraVirtual;
  nombre: string;
  ancho: number;
  alto: number;
  fps: number;
  calidadJpeg: number;
}

export const PERFILES_CAMARA_VIRTUAL: Record<CalidadCamaraVirtual, PerfilCamaraVirtual> = {
  fluida: { id: "fluida", nombre: "Fluida (360p · 30 fps)", ancho: 640, alto: 360, fps: 30, calidadJpeg: 0.58 },
  balanceada: { id: "balanceada", nombre: "Balanceada (540p · 30 fps)", ancho: 960, alto: 540, fps: 30, calidadJpeg: 0.62 },
  hd: { id: "hd", nombre: "HD (720p · 24 fps)", ancho: 1280, alto: 720, fps: 24, calidadJpeg: 0.66 },
};

export interface DatosSubtituloCamara {
  frase: string;
  glosas: string[];
  mostrarPuntos: boolean;
  mostrarSubtitulos: boolean;
  filtroCss?: string;
}

export interface OpcionesCamaraVirtual {
  videoEl: () => HTMLVideoElement | null;
  cuadroEl?: () => Cuadro | null;
  overlayEl?: () => HTMLCanvasElement | null;
  obtenerDatos: () => DatosSubtituloCamara;
  calidad?: CalidadCamaraVirtual;
  ancho?: number;
  alto?: number;
  fps?: number;
  calidadJpeg?: number;
  onListo?: (info: { dispositivo: string; ancho: number; alto: number }) => void;
  onError?: (mensaje: string) => void;
  onCerrar?: () => void;
}

export interface SesionCamaraVirtualWeb {
  detener: () => void;
}

interface TrackProcessorCtor {
  new (init: { track: MediaStreamTrack }): { readable: ReadableStream<VideoFrame> };
}

function urlWebSocketCamara(ancho: number, alto: number, fps: number): string {
  const base = urlBase();
  const wsBase = base.startsWith("https://")
    ? base.replace(/^https:/, "wss:")
    : base.replace(/^http:/, "ws:");
  return `${wsBase}/camara-virtual/stream?ancho=${ancho}&alto=${alto}&fps=${fps}`;
}

/** Divide una frase larga en hasta 2 líneas limpias para subtítulos legibles en videollamada. */
export function dividirLineasSubtitulo(texto: string, maxCaracteres = 44): string[] {
  const limpio = texto.trim().replace(/\s+/g, " ");
  if (!limpio) return [];
  const palabras = limpio.split(" ");
  const lineas: string[] = [];
  let actual = "";

  for (const palabra of palabras) {
    const candidato = actual ? `${actual} ${palabra}` : palabra;
    if (candidato.length <= maxCaracteres) {
      actual = candidato;
    } else {
      if (actual) lineas.push(actual);
      actual = palabra;
      if (lineas.length >= 2) break;
    }
  }
  if (actual && lineas.length < 2) {
    lineas.push(actual);
  } else if (actual && lineas.length === 2) {
    const ultima = lineas[1]!;
    lineas[1] = ultima.length > maxCaracteres - 1 ? `${ultima.slice(0, maxCaracteres - 1)}…` : `${ultima}…`;
  }
  return lineas;
}

function obtenerPistaVideo(video: HTMLVideoElement | null): MediaStreamTrack | null {
  if (!video || !video.srcObject) return null;
  const stream = video.srcObject as MediaStream;
  if (typeof stream.getVideoTracks !== "function") return null;
  return stream.getVideoTracks()[0] ?? null;
}

/** Ruta rápida: MediaStreamTrackProcessor → Web Worker dedicado (cero contención con MediaPipe). */
function iniciarConWorker(
  opciones: OpcionesCamaraVirtual,
  pistaOriginal: MediaStreamTrack,
  wsUrl: string,
  ancho: number,
  alto: number,
  fps: number,
  calidadJpeg: number,
): SesionCamaraVirtualWeb | null {
  const Ctor = (window as unknown as { MediaStreamTrackProcessor?: TrackProcessorCtor }).MediaStreamTrackProcessor;
  if (!Ctor || typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") {
    return null;
  }

  let clon: MediaStreamTrack;
  let readable: ReadableStream<VideoFrame>;
  let worker: Worker;
  try {
    clon = pistaOriginal.clone();
    readable = new Ctor({ track: clon }).readable;
    worker = new Worker(new URL("./camaraVirtualWorker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }

  let detenido = false;
  let ultimaFirma = "";

  // Envía cambios de subtítulos / filtros y (solo si mostrarPuntos está activo) coordenadas ligeras al Worker.
  const timerDatos = window.setInterval(() => {
    if (detenido) return;
    const d = opciones.obtenerDatos();
    const firma = `${d.mostrarSubtitulos}|${d.mostrarPuntos}|${d.filtroCss ?? ""}|${d.frase}|${d.glosas.join(",")}`;
    if (firma !== ultimaFirma) {
      ultimaFirma = firma;
      worker.postMessage({ tipo: "datos", datos: d });
    }
    if (d.mostrarPuntos && opciones.cuadroEl) {
      const c = opciones.cuadroEl();
      worker.postMessage({
        tipo: "cuadro",
        cuadro: c ? { mano_izquierda: c.mano_izquierda, mano_derecha: c.mano_derecha } : null,
      });
    }
  }, 60);

  const limpiar = () => {
    if (detenido) return;
    detenido = true;
    window.clearInterval(timerDatos);
    try {
      worker.postMessage({ tipo: "detener" });
      worker.terminate();
    } catch {
      /* ignorar */
    }
    try {
      clon.stop();
    } catch {
      /* ignorar */
    }
    opciones.onCerrar?.();
  };

  worker.onmessage = (ev: MessageEvent<{ tipo?: string; dispositivo?: string; ancho?: number; alto?: number; mensaje?: string }>) => {
    if (detenido) return;
    const m = ev.data;
    if (m.tipo === "listo") {
      opciones.onListo?.({
        dispositivo: m.dispositivo ?? "OBS Virtual Camera",
        ancho: m.ancho ?? ancho,
        alto: m.alto ?? alto,
      });
    } else if (m.tipo === "error") {
      opciones.onError?.(m.mensaje ?? "No se pudo iniciar la cámara virtual.");
      limpiar();
    } else if (m.tipo === "cerrado") {
      limpiar();
    }
  };

  worker.onerror = () => {
    if (!detenido) {
      opciones.onError?.("Se detuvo el hilo de cámara virtual.");
      limpiar();
    }
  };

  worker.postMessage(
    {
      tipo: "iniciar",
      wsUrl,
      tokenSesion: obtenerTokenSesionSincrono(),
      ancho,
      alto,
      fps,
      calidadJpeg,
      readable,
      datos: opciones.obtenerDatos(),
    },
    [readable as unknown as Transferable],
  );

  return { detener: limpiar };
}

/** Respaldo si el navegador no soporta MediaStreamTrackProcessor (o la pista aún está cargando). */
function iniciarRespaldoCanvas(
  opciones: OpcionesCamaraVirtual,
  wsUrl: string,
  ancho: number,
  alto: number,
  fps: number,
  calidadJpeg: number,
): SesionCamaraVirtualWeb {
  const canvas = document.createElement("canvas");
  canvas.width = ancho;
  canvas.height = alto;
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  const subprotocolos = subprotocolosWebSocketSesion(obtenerTokenSesionSincrono());
  const ws = subprotocolos ? new WebSocket(wsUrl, subprotocolos) : new WebSocket(wsUrl);
  ws.binaryType = "arraybuffer";

  let detenido = false;
  let listo = false;
  let codificando = false;
  let timer: number | null = null;

  const limpiar = () => {
    if (detenido) return;
    detenido = true;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    try {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
    } catch {
      /* ignorar */
    }
    opciones.onCerrar?.();
  };

  const emitir = () => {
    if (detenido || !listo || codificando || !ctx || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 65_000) return;
    const video = opciones.videoEl();
    if (!video || video.readyState < 2 || video.videoWidth <= 0) return;

    const datos = opciones.obtenerDatos();
    ctx.fillStyle = "#0b0d11";
    ctx.fillRect(0, 0, ancho, alto);
    if (datos.filtroCss && datos.filtroCss !== "none") {
      ctx.save();
      ctx.filter = datos.filtroCss;
      ctx.drawImage(video, 0, 0, ancho, alto);
      ctx.restore();
    } else {
      ctx.drawImage(video, 0, 0, ancho, alto);
    }

    codificando = true;
    canvas.toBlob(
      (blob) => {
        if (!blob || detenido || ws.readyState !== WebSocket.OPEN) {
          codificando = false;
          return;
        }
        void blob
          .arrayBuffer()
          .then((buf) => {
            if (!detenido && ws.readyState === WebSocket.OPEN) ws.send(buf);
          })
          .finally(() => {
            codificando = false;
          });
      },
      "image/jpeg",
      calidadJpeg,
    );
  };

  ws.onmessage = (ev) => {
    if (detenido || typeof ev.data !== "string") return;
    try {
      const msg = JSON.parse(ev.data) as { tipo?: string; dispositivo?: string; ancho?: number; alto?: number; mensaje?: string };
      if (msg.tipo === "listo") {
        listo = true;
        opciones.onListo?.({
          dispositivo: msg.dispositivo ?? "OBS Virtual Camera",
          ancho: msg.ancho ?? ancho,
          alto: msg.alto ?? alto,
        });
        timer = window.setInterval(emitir, Math.max(20, Math.floor(1000 / fps)));
      } else if (msg.tipo === "error") {
        opciones.onError?.(msg.mensaje ?? "No se pudo iniciar la cámara virtual.");
        limpiar();
      }
    } catch {
      /* ignorar */
    }
  };
  ws.onerror = () => {
    if (!detenido) {
      opciones.onError?.("No pudimos conectar con el servicio de cámara virtual.");
      limpiar();
    }
  };
  ws.onclose = () => {
    if (!detenido && !listo) opciones.onError?.("La cámara virtual cerró la conexión.");
    limpiar();
  };

  return { detener: limpiar };
}

export function iniciarCamaraVirtual(opciones: OpcionesCamaraVirtual): SesionCamaraVirtualWeb {
  const perfil = PERFILES_CAMARA_VIRTUAL[opciones.calidad ?? "balanceada"];
  const ancho = opciones.ancho ?? perfil.ancho;
  const alto = opciones.alto ?? perfil.alto;
  const fps = opciones.fps ?? perfil.fps;
  const calidadJpeg = opciones.calidadJpeg ?? perfil.calidadJpeg;
  const wsUrl = urlWebSocketCamara(ancho, alto, fps);

  let detenido = false;
  let sesionInterna: SesionCamaraVirtualWeb | null = null;
  let timerEspera: number | null = null;

  const arrancar = () => {
    if (detenido) return;
    const pista = obtenerPistaVideo(opciones.videoEl());
    if (pista) {
      const conWorker = iniciarConWorker(opciones, pista, wsUrl, ancho, alto, fps, calidadJpeg);
      if (conWorker) {
        sesionInterna = conWorker;
        return;
      }
    }
    sesionInterna = iniciarRespaldoCanvas(opciones, wsUrl, ancho, alto, fps, calidadJpeg);
  };

  // Si la webcam aún no ha adjuntado `srcObject`, espera hasta 1.5 s para arrancar en modo Worker hardware.
  if (obtenerPistaVideo(opciones.videoEl())) {
    arrancar();
  } else {
    let intentos = 0;
    timerEspera = window.setInterval(() => {
      intentos += 1;
      if (detenido) {
        if (timerEspera !== null) window.clearInterval(timerEspera);
        return;
      }
      if (obtenerPistaVideo(opciones.videoEl()) || intentos >= 15) {
        if (timerEspera !== null) {
          window.clearInterval(timerEspera);
          timerEspera = null;
        }
        arrancar();
      }
    }, 100);
  }

  return {
    detener: () => {
      detenido = true;
      if (timerEspera !== null) {
        window.clearInterval(timerEspera);
        timerEspera = null;
      }
      sesionInterna?.detener();
      sesionInterna = null;
    },
  };
}
