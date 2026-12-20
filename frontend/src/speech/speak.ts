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

export function reiniciarVozServidor(): void {
  servidorNoDisponibleHasta = 0;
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
  frase.onend = () => alTerminar?.();
  frase.onerror = () => alTerminar?.();
  window.speechSynthesis.speak(frase);
  return true;
}

async function reproducir(blob: Blob, alTerminar?: () => void): Promise<void> {
  liberarAudio();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  urlActual = url;
  audioActual = audio;
  audio.onended = () => {
    liberarAudio();
    alTerminar?.();
  };
  audio.onerror = () => {
    liberarAudio();
    alTerminar?.();
  };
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
      await reproducir(audio, alTerminar);
      return "servidor";
    } catch (e) {
      if (mio !== ticket) return "ninguna";
      if (e instanceof ErrorApi && e.codigo === "voz_no_disponible") {
        servidorNoDisponibleHasta = Date.now() + PAUSA_SERVIDOR_MS;
      }
      liberarAudio();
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
}
