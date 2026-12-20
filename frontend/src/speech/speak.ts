// Persona 1 · Frontend · spec frontend-app
// Tareas 6 y 15. Lectura en voz alta: primero el audio de POST /voz (Polly) y, si el backend responde 503,
// no responde o el navegador no deja reproducirlo, la voz del navegador (es-CO) con speechSynthesis.
import { ErrorApi, sintetizarVoz } from "../api/client";

/** Máximo de caracteres que acepta POST /voz según el contrato. */
export const MAX_TEXTO_VOZ = 300;
const PAUSA_SERVIDOR_MS = 60_000;

export type OrigenVoz = "servidor" | "navegador" | "ninguna";

let ticket = 0;
let audioActual: HTMLAudioElement | null = null;
let urlActual: string | null = null;
let servidorNoDisponibleHasta = 0;
let hablandoActivo = false;
let silencioPostHablaHasta = 0;
let temporizadorSeguridadHabla: ReturnType<typeof setTimeout> | null = null;
const suscriptoresHabla = new Set<(hablando: boolean) => void>();

const MARGEN_ANTI_ECO_MS = 1500;

function emitirEstadoHabla(activo: boolean): void {
  for (const fn of suscriptoresHabla) {
    try {
      fn(activo);
    } catch {
      /* ignorar error en listener */
    }
  }
}

function iniciarProteccionEco(duracionMaxMs: number): void {
  if (temporizadorSeguridadHabla !== null) {
    globalThis.clearTimeout(temporizadorSeguridadHabla);
  }
  hablandoActivo = true;
  emitirEstadoHabla(true);
  // Respaldo por si speechSynthesis en WebView2 no dispara onend.
  temporizadorSeguridadHabla = globalThis.setTimeout(() => {
    finalizarProteccionEco();
  }, Math.max(4000, Math.min(25000, duracionMaxMs)));
}

function finalizarProteccionEco(): void {
  if (temporizadorSeguridadHabla !== null) {
    globalThis.clearTimeout(temporizadorSeguridadHabla);
    temporizadorSeguridadHabla = null;
  }
  const estabaActivo = hablandoActivo;
  hablandoActivo = false;
  silencioPostHablaHasta = Math.max(silencioPostHablaHasta, Date.now() + MARGEN_ANTI_ECO_MS);
  if (estabaActivo) emitirEstadoHabla(false);
}

/** Extiende la ventana anti-eco (ej. al reproducir un clip grabado con "Oír comando"). */
export function silenciarPorEco(ms = MARGEN_ANTI_ECO_MS): void {
  silencioPostHablaHasta = Math.max(silencioPostHablaHasta, Date.now() + ms);
}

/** True mientras el sistema está hablando o dentro de la ventana anti-eco posterior. */
export function estaHablandoSistema(): boolean {
  if (hablandoActivo) return true;
  if (Date.now() < silencioPostHablaHasta) return true;
  if (vozDisponible() && window.speechSynthesis.speaking) return true;
  return false;
}

export function suscribirEstadoHabla(fn: (hablando: boolean) => void): () => void {
  suscriptoresHabla.add(fn);
  return () => {
    suscriptoresHabla.delete(fn);
  };
}

export function reiniciarVozServidor(): void {
  servidorNoDisponibleHasta = 0;
  hablandoActivo = false;
  silencioPostHablaHasta = 0;
  if (temporizadorSeguridadHabla !== null) {
    globalThis.clearTimeout(temporizadorSeguridadHabla);
    temporizadorSeguridadHabla = null;
  }
}

export function vozDisponible(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function liberarAudio(): void {
  if (audioActual) {
    audioActual.onended = null;
    audioActual.onerror = null;
    audioActual.pause();
    audioActual = null;
  }
  if (urlActual) {
    URL.revokeObjectURL(urlActual);
    urlActual = null;
  }
}

function hablarConNavegador(texto: string, alTerminar?: () => void): boolean {
  if (!vozDisponible()) return false;
  window.speechSynthesis.cancel();
  const frase = new SpeechSynthesisUtterance(texto);
  frase.lang = "es-CO";
  const voz = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith("es"));
  if (voz) frase.voice = voz;
  let finalizado = false;
  const concluir = () => {
    if (finalizado) return;
    finalizado = true;
    finalizarProteccionEco();
    alTerminar?.();
  };
  frase.onend = concluir;
  frase.onerror = concluir;
  iniciarProteccionEco(Math.max(4500, texto.length * 110));
  window.speechSynthesis.speak(frase);
  return true;
}

async function reproducir(blob: Blob, duracionEstimadaMs: number, alTerminar?: () => void): Promise<void> {
  liberarAudio();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  urlActual = url;
  audioActual = audio;
  let finalizado = false;
  const concluir = () => {
    if (finalizado) return;
    finalizado = true;
    liberarAudio();
    finalizarProteccionEco();
    alTerminar?.();
  };
  audio.onended = concluir;
  audio.onerror = concluir;
  iniciarProteccionEco(duracionEstimadaMs);
  await audio.play();
}

/**
 * Lee el texto en voz alta. El texto siempre debe seguir visible en pantalla: nada llega solo por audio.
 * Devuelve quién habló. `alTerminar` se llama una sola vez cuando termina, falla o no hay voz disponible.
 */
export async function hablar(texto: string, alTerminar?: () => void): Promise<OrigenVoz> {
  const limpio = texto.trim();
  if (!limpio) {
    alTerminar?.();
    return "ninguna";
  }
  const mio = ++ticket;
  const intentarServidor = limpio.length <= MAX_TEXTO_VOZ && Date.now() >= servidorNoDisponibleHasta;
  if (intentarServidor) {
    try {
      const audio = await sintetizarVoz({ texto: limpio });
      if (mio !== ticket) return "ninguna"; // alguien detuvo o pidió otra lectura mientras llegaba el audio
      await reproducir(audio, Math.max(5000, limpio.length * 110), alTerminar);
      return "servidor";
    } catch (e) {
      if (mio !== ticket) return "ninguna";
      if (e instanceof ErrorApi && e.codigo === "voz_no_disponible") {
        servidorNoDisponibleHasta = Date.now() + PAUSA_SERVIDOR_MS;
      }
      liberarAudio();
      finalizarProteccionEco();
      // 503 (voz_no_disponible), sin conexión o autoplay bloqueado: se usa la voz del navegador.
    }
  }
  if (hablarConNavegador(limpio, alTerminar)) return "navegador";
  alTerminar?.();
  return "ninguna";
}

export function detenerVoz(): void {
  ticket += 1;
  liberarAudio();
  if (vozDisponible()) window.speechSynthesis.cancel();
  finalizarProteccionEco();
}
