// Comandos de voz personales: almacenamiento local, grabación de audio (para "Oír comando"),
// coincidencia tolerante de frases en español y reproducción.
import { hablar, silenciarPorEco } from "../speech/speak";
import { borrarAccionEscritorio } from "./escritorio";

export interface ComandoVoz {
  id: string;
  nombre: string;
  /** Frase hablada que dispara este comando (ej.: "modo trabajo"). */
  frase: string;
  /** Clip de audio grabado del micrófono en data URL (base64) para "Oír comando". */
  audioDataUrl: string | null;
  creado: string;
}

const CLAVE_COMANDOS = "senas-vivas.comandos-voz.v1";

export function esComandoVozId(id: string): boolean {
  return id.startsWith("voz-");
}

export function normalizarFraseVoz(texto: string): string {
  return texto
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function listarComandosVoz(): ComandoVoz[] {
  try {
    const crudo = window.localStorage.getItem(CLAVE_COMANDOS);
    if (!crudo) return [];
    const parsed = JSON.parse(crudo) as ComandoVoz[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function obtenerComandoVoz(id: string): ComandoVoz | null {
  return listarComandosVoz().find((c) => c.id === id) ?? null;
}

export function guardarComandoVoz(entrada: {
  nombre: string;
  frase: string;
  audioDataUrl: string | null;
}): ComandoVoz {
  const nombre = entrada.nombre.trim().slice(0, 40);
  const frase = (entrada.frase.trim() || nombre).slice(0, 120);
  if (!nombre) throw new Error("Escribe un nombre para el comando de voz.");

  const lista = listarComandosVoz();
  const clave = normalizarFraseVoz(nombre);
  if (lista.some((c) => normalizarFraseVoz(c.nombre) === clave)) {
    throw new Error("Ya tienes un comando de voz con ese nombre.");
  }

  const nuevo: ComandoVoz = {
    id: `voz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    nombre,
    frase,
    audioDataUrl: entrada.audioDataUrl,
    creado: new Date().toISOString(),
  };
  const actualizada = [nuevo, ...lista];
  try {
    window.localStorage.setItem(CLAVE_COMANDOS, JSON.stringify(actualizada));
  } catch {
    // Si el clip de audio excede la cuota de localStorage, guardamos el comando sin el audio crudo (usará voz sintética en "Oír comando").
    const sinAudio: ComandoVoz = { ...nuevo, audioDataUrl: null };
    window.localStorage.setItem(CLAVE_COMANDOS, JSON.stringify([sinAudio, ...lista]));
    return sinAudio;
  }
  return nuevo;
}

export function eliminarComandoVoz(id: string): void {
  const lista = listarComandosVoz().filter((c) => c.id !== id);
  try {
    window.localStorage.setItem(CLAVE_COMANDOS, JSON.stringify(lista));
  } catch {
    /* ignorar */
  }
  borrarAccionEscritorio(id);
}

function contieneFrasePorPalabras(texto: string, frase: string): boolean {
  return ` ${texto} `.includes(` ${frase} `);
}

/** Busca el comando de voz cuya frase (o nombre) coincide por palabras completas con lo reconocido del micrófono. */
export function coincideComandoVoz(transcripcion: string, comandos: readonly ComandoVoz[]): ComandoVoz | null {
  const escuchado = normalizarFraseVoz(transcripcion);
  if (!escuchado) return null;

  let mejor: { comando: ComandoVoz; puntaje: number } | null = null;
  for (const cmd of comandos) {
    const objetivos = [normalizarFraseVoz(cmd.frase), normalizarFraseVoz(cmd.nombre)].filter(Boolean);
    for (const objetivo of objetivos) {
      let puntaje = 0;
      if (escuchado === objetivo) {
        puntaje = 1000 + objetivo.length;
      } else if (contieneFrasePorPalabras(escuchado, objetivo)) {
        puntaje = 500 + objetivo.length;
      }
      if (puntaje > 0 && (!mejor || puntaje > mejor.puntaje)) {
        mejor = { comando: cmd, puntaje };
      }
    }
  }
  return mejor?.comando ?? null;
}

/** Reproduce el audio grabado del comando de voz (o lo lee con voz sintética si no tiene audio). Devuelve función para detener. */
export function reproducirComandoVoz(cmd: ComandoVoz, alTerminar?: () => void): () => void {
  if (cmd.audioDataUrl) {
    const audio = new Audio(cmd.audioDataUrl);
    let detenido = false;
    silenciarPorEco(4500);
    const terminar = () => {
      if (detenido) return;
      detenido = true;
      silenciarPorEco(1500);
      alTerminar?.();
    };
    audio.onended = terminar;
    audio.onerror = () => {
      if (detenido) return;
      void hablar(cmd.frase || cmd.nombre, terminar);
    };
    void audio.play().catch(() => {
      if (!detenido) void hablar(cmd.frase || cmd.nombre, terminar);
    });
    return () => {
      detenido = true;
      audio.pause();
      audio.currentTime = 0;
      silenciarPorEco(1000);
    };
  }
  void hablar(cmd.frase || cmd.nombre, alTerminar);
  return () => undefined;
}

/** Convierte un Blob de audio grabado en data URL para guardarlo junto al comando. */
export function blobADataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onloadend = () => {
      if (typeof lector.result === "string") resolve(lector.result);
      else reject(new Error("No se pudo leer la grabación de audio."));
    };
    lector.onerror = () => reject(new Error("Error leyendo la grabación de audio."));
    lector.readAsDataURL(blob);
  });
}

// Tipos mínimos para SpeechRecognition (Web Speech API en Chromium/WebView2).
export interface ReconocimientoVozWeb {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function crearReconocimientoVoz(): ReconocimientoVozWeb | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => ReconocimientoVozWeb;
    webkitSpeechRecognition?: new () => ReconocimientoVozWeb;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = "es-CO";
  return rec;
}
