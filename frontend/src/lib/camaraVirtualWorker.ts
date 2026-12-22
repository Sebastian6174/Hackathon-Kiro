/// <reference lib="webworker" />
// Web Worker dedicado para la Cámara Virtual de Señas Vivas.
// Recibe VideoFrames directos de la cámara (MediaStreamTrackProcessor), compone subtítulos en caché
// y envía JPEG por su propio WebSocket en un hilo 100 % separado de MediaPipe y React.

interface Punto {
  x: number;
  y: number;
}

interface CuadroLigero {
  mano_izquierda: Punto[] | null;
  mano_derecha: Punto[] | null;
}

interface DatosWorker {
  frase: string;
  glosas: string[];
  mostrarPuntos: boolean;
  mostrarSubtitulos: boolean;
  filtroCss?: string;
}

type MensajeEntrada =
  | {
      tipo: "iniciar";
      wsUrl: string;
      tokenSesion?: string;
      ancho: number;
      alto: number;
      fps: number;
      calidadJpeg: number;
      readable: ReadableStream<VideoFrame>;
      datos: DatosWorker;
    }
  | { tipo: "datos"; datos: DatosWorker }
  | { tipo: "cuadro"; cuadro: CuadroLigero | null }
  | { tipo: "detener" };

const CONEXIONES_MANO: readonly [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

let detenido = false;
let ws: WebSocket | null = null;
let lector: ReadableStreamDefaultReader<VideoFrame> | null = null;
let ultimoFrame: VideoFrame | null = null;
let datosActuales: DatosWorker = {
  frase: "",
  glosas: [],
  mostrarPuntos: false,
  mostrarSubtitulos: true,
  filtroCss: "none",
};
let cuadroActual: CuadroLigero | null = null;

function dividirLineas(texto: string, maxCaracteres = 44): string[] {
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

function rectRedondeado(
  ctx: OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radio = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radio, y);
  ctx.arcTo(x + w, y, x + w, y + h, radio);
  ctx.arcTo(x + w, y + h, x, y + h, radio);
  ctx.arcTo(x, y + h, x, y, radio);
  ctx.arcTo(x, y, x + w, y, radio);
  ctx.closePath();
}

function renderizarSubtitulos(
  ctx: OffscreenCanvasRenderingContext2D,
  ancho: number,
  alto: number,
  frase: string,
  glosasTexto: string,
  mostrarSubtitulos: boolean,
): void {
  ctx.clearRect(0, 0, ancho, alto);
  const k = ancho / 1280;

  const padX = Math.round(28 * k);
  const padY = Math.round(24 * k);
  const badgeW = Math.round(224 * k);
  const badgeH = Math.round(38 * k);
  ctx.save();
  rectRedondeado(ctx, padX, padY, badgeW, badgeH, badgeH / 2);
  ctx.fillStyle = "rgba(11, 13, 17, 0.72)";
  ctx.fill();
  ctx.strokeStyle = "rgba(215, 255, 63, 0.35)";
  ctx.lineWidth = Math.max(1, 1.5 * k);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(padX + 20 * k, padY + badgeH / 2, Math.max(3, 5.5 * k), 0, Math.PI * 2);
  ctx.fillStyle = "#d7ff3f";
  ctx.fill();

  ctx.fillStyle = "#f4f6fa";
  ctx.font = `700 ${Math.max(10, Math.round(14 * k))}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("IRIS · LSC", padX + 34 * k, padY + badgeH / 2 + 1);
  ctx.restore();

  if (!mostrarSubtitulos || (!frase && !glosasTexto)) return;

  const lineas = frase ? dividirLineas(frase, 44) : dividirLineas(glosasTexto, 48);
  const mostrarLineaGlosas = Boolean(frase && glosasTexto);
  const altoLinea = Math.round(44 * k);
  const altoGlosas = mostrarLineaGlosas ? Math.round(24 * k) : 0;
  const altoCaja = Math.round(30 * k) + altoGlosas + lineas.length * altoLinea;
  const anchoCaja = Math.min(ancho - Math.round(80 * k), Math.round(1080 * k));
  const xCaja = (ancho - anchoCaja) / 2;
  const yCaja = alto - altoCaja - Math.round(30 * k);

  ctx.save();
  rectRedondeado(ctx, xCaja, yCaja, anchoCaja, altoCaja, Math.round(18 * k));
  ctx.fillStyle = "rgba(10, 12, 16, 0.84)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = Math.max(1, 1.5 * k);
  ctx.stroke();

  rectRedondeado(ctx, xCaja + 14 * k, yCaja + 14 * k, Math.max(3, 6 * k), altoCaja - 28 * k, 3);
  ctx.fillStyle = "#d7ff3f";
  ctx.fill();

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let cursorY = yCaja + 16 * k;

  if (mostrarLineaGlosas) {
    ctx.fillStyle = "#d7ff3f";
    ctx.font = `700 ${Math.max(10, Math.round(15 * k))}px Inter, system-ui, sans-serif`;
    ctx.fillText(`LSC · ${glosasTexto.slice(0, 70)}`, xCaja + 36 * k, cursorY + 10 * k);
    cursorY += altoGlosas;
  }

  ctx.fillStyle = "#ffffff";
  const tamFuente = frase ? Math.max(16, Math.round(34 * k)) : Math.max(14, Math.round(28 * k));
  ctx.font = `${frase ? 700 : 600} ${tamFuente}px Inter, system-ui, sans-serif`;
  for (const linea of lineas) {
    ctx.fillText(linea, xCaja + 36 * k, cursorY + altoLinea / 2);
    cursorY += altoLinea;
  }
  ctx.restore();
}

function dibujarMano(
  ctx: OffscreenCanvasRenderingContext2D,
  puntos: Punto[] | null,
  ox: number,
  oy: number,
  nw: number,
  nh: number,
): void {
  if (!puntos || puntos.length < 21) return;
  ctx.save();
  ctx.strokeStyle = "rgba(215, 255, 63, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [a, b] of CONEXIONES_MANO) {
    const pa = puntos[a];
    const pb = puntos[b];
    if (!pa || !pb) continue;
    ctx.moveTo(ox + pa.x * nw, oy + pa.y * nh);
    ctx.lineTo(ox + pb.x * nw, oy + pb.y * nh);
  }
  ctx.stroke();

  ctx.fillStyle = "#d7ff3f";
  for (const p of puntos) {
    ctx.beginPath();
    ctx.arc(ox + p.x * nw, oy + p.y * nh, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function cerrarTodo(): void {
  if (detenido) return;
  detenido = true;
  if (ultimoFrame) {
    try {
      ultimoFrame.close();
    } catch {
      /* ignorar */
    }
    ultimoFrame = null;
  }
  if (lector) {
    void lector.cancel().catch(() => undefined);
    lector = null;
  }
  if (ws) {
    try {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    } catch {
      /* ignorar */
    }
    ws = null;
  }
  self.postMessage({ tipo: "cerrado" });
}

self.onmessage = (ev: MessageEvent<MensajeEntrada>) => {
  const msg = ev.data;
  if (msg.tipo === "datos") {
    datosActuales = msg.datos;
    return;
  }
  if (msg.tipo === "cuadro") {
    cuadroActual = msg.cuadro;
    return;
  }
  if (msg.tipo === "detener") {
    cerrarTodo();
    return;
  }
  if (msg.tipo !== "iniciar") return;

  detenido = false;
  datosActuales = msg.datos;
  const { wsUrl, tokenSesion, ancho, alto, fps, calidadJpeg, readable } = msg;
  const intervaloMinMs = Math.max(16, Math.floor(1000 / fps));

  const canvas = new OffscreenCanvas(ancho, alto);
  const ctx = canvas.getContext("2d", { alpha: false });
  const capaSubs = new OffscreenCanvas(ancho, alto);
  const ctxSubs = capaSubs.getContext("2d");

  let listo = false;
  let ultimaClaveSubs = "__init__";
  let esperandoFrame: (() => void) | null = null;

  const tokenLimpio = (tokenSesion ?? "").trim();
  const socket = tokenLimpio
    ? new WebSocket(wsUrl, ["iris-v1", `iris-auth.${tokenLimpio}`])
    : new WebSocket(wsUrl);
  socket.binaryType = "arraybuffer";
  ws = socket;

  // 1) Bucle lector de hardware VideoFrames: SIEMPRE conserva solo el más reciente (0 acumulación).
  const leerFrames = async () => {
    const reader = readable.getReader();
    lector = reader;
    try {
      while (!detenido) {
        const { value: frame, done } = await reader.read();
        if (done || !frame) break;
        if (detenido) {
          frame.close();
          break;
        }
        if (ultimoFrame) {
          ultimoFrame.close();
        }
        ultimoFrame = frame;
        if (esperandoFrame) {
          const despertar = esperandoFrame;
          esperandoFrame = null;
          despertar();
        }
      }
    } catch {
      /* pista cerrada */
    } finally {
      try {
        reader.releaseLock();
      } catch {
        /* ignorar */
      }
    }
  };

  // 2) Bomba de codificación JPEG en este Worker dedicado (independiente de MediaPipe y React).
  const bombearEnvio = async () => {
    let ultimoEnvio = 0;
    while (!detenido && ctx) {
      if (!ultimoFrame) {
        await new Promise<void>((resolve) => {
          esperandoFrame = resolve;
          setTimeout(() => {
            if (esperandoFrame === resolve) {
              esperandoFrame = null;
              resolve();
            }
          }, 120);
        });
      }
      if (detenido) break;
      const frame = ultimoFrame;
      ultimoFrame = null;
      if (!frame) continue;

      const ahora = performance.now();
      if (!listo || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 65_000 || ahora - ultimoEnvio < intervaloMinMs - 4) {
        frame.close();
        continue;
      }
      ultimoEnvio = ahora;

      const fw = frame.displayWidth || frame.codedWidth;
      const fh = frame.displayHeight || frame.codedHeight;
      const escala = Math.max(ancho / Math.max(1, fw), alto / Math.max(1, fh));
      const nw = fw * escala;
      const nh = fh * escala;
      const ox = (ancho - nw) / 2;
      const oy = (alto - nh) / 2;

      if (datosActuales.filtroCss && datosActuales.filtroCss !== "none") {
        ctx.save();
        ctx.filter = datosActuales.filtroCss;
        ctx.drawImage(frame, ox, oy, nw, nh);
        ctx.restore();
      } else {
        ctx.drawImage(frame, ox, oy, nw, nh);
      }
      // Liberamos la textura de hardware de inmediato (antes de comprimir JPEG).
      frame.close();

      if (datosActuales.mostrarPuntos && cuadroActual) {
        dibujarMano(ctx, cuadroActual.mano_izquierda, ox, oy, nw, nh);
        dibujarMano(ctx, cuadroActual.mano_derecha, ox, oy, nw, nh);
      }

      if (ctxSubs) {
        const frase = datosActuales.frase.trim();
        const glosasTexto =
          datosActuales.glosas.length > 0
            ? datosActuales.glosas.map((g) => g.replace(/_/g, " ")).join(" · ")
            : "";
        const clave = `${datosActuales.mostrarSubtitulos ? 1 : 0}|${frase}|${glosasTexto}`;
        if (clave !== ultimaClaveSubs) {
          ultimaClaveSubs = clave;
          renderizarSubtitulos(ctxSubs, ancho, alto, frase, glosasTexto, datosActuales.mostrarSubtitulos);
        }
        ctx.drawImage(capaSubs, 0, 0);
      }

      try {
        const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: calidadJpeg });
        if (detenido || socket.readyState !== WebSocket.OPEN) break;
        const buf = await blob.arrayBuffer();
        if (!detenido && socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 90_000) {
          socket.send(buf);
        }
      } catch {
        /* ignorar error puntual de cuadro */
      }
    }
  };

  socket.onmessage = (ev) => {
    if (detenido || typeof ev.data !== "string") return;
    try {
      const m = JSON.parse(ev.data) as {
        tipo?: string;
        dispositivo?: string;
        ancho?: number;
        alto?: number;
        mensaje?: string;
      };
      if (m.tipo === "listo") {
        listo = true;
        self.postMessage({
          tipo: "listo",
          dispositivo: m.dispositivo ?? "OBS Virtual Camera",
          ancho: m.ancho ?? ancho,
          alto: m.alto ?? alto,
        });
        void leerFrames();
        void bombearEnvio();
      } else if (m.tipo === "error") {
        self.postMessage({ tipo: "error", mensaje: m.mensaje ?? "No se pudo iniciar la cámara virtual." });
        cerrarTodo();
      }
    } catch {
      /* ignorar */
    }
  };

  socket.onerror = () => {
    if (!detenido) {
      self.postMessage({ tipo: "error", mensaje: "No pudimos conectar con el servicio de cámara virtual." });
      cerrarTodo();
    }
  };

  socket.onclose = () => {
    if (!detenido && !listo) {
      self.postMessage({ tipo: "error", mensaje: "La cámara virtual cerró la conexión." });
    }
    cerrarTodo();
  };
};
