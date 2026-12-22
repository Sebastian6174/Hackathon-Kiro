// Persona 1 · Frontend · spec frontend-app
// Tareas 6 y 15. Lectura en voz alta: primero el audio de POST /voz (Polly) y, si el backend responde 503,
// no responde o el navegador no deja reproducirlo, la voz del navegador (es-CO) con speechSynthesis.
import { ErrorApi, sintetizarVoz, sintetizarVozLocal, sintetizarVozNatural } from "../api/client";

/** Máximo de caracteres que acepta POST /voz según el contrato. */
export const MAX_TEXTO_VOZ = 300;
const PAUSA_SERVIDOR_MS = 15 * 60_000;
const MAX_CACHE_AUDIO = 64;

export type OrigenVoz = "servidor" | "videollamada" | "navegador" | "ninguna";

export interface OpcionVozSalida {
  id: string;
  nombre: string;
  detalle: string;
}

export const VOCES_SALIDA: readonly OpcionVozSalida[] = [
  { id: "en-US-AvaMultilingualNeural", nombre: "Ava · Bilingüe ES + EN (Neural)", detalle: "Pronuncia español e inglés natural (Edge, Meet, Code) · gratis" },
  { id: "en-US-AndrewMultilingualNeural", nombre: "Andrew · Bilingüe ES + EN (Neural)", detalle: "Voz masculina bilingüe español e inglés natural · gratis" },
  { id: "en-US-EmmaMultilingualNeural", nombre: "Emma · Bilingüe ES + EN (Neural)", detalle: "Voz femenina cálida bilingüe español e inglés · gratis" },
  { id: "en-US-BrianMultilingualNeural", nombre: "Brian · Bilingüe ES + EN (Neural)", detalle: "Voz masculina clara bilingüe español e inglés · gratis" },
  { id: "es-CO-SalomeNeural", nombre: "Salomé · Colombia (Neural)", detalle: "Voz femenina natural de Colombia · gratis" },
  { id: "es-CO-GonzaloNeural", nombre: "Gonzalo · Colombia (Neural)", detalle: "Voz masculina natural de Colombia · gratis" },
  { id: "es-MX-DaliaNeural", nombre: "Dalia · México (Neural)", detalle: "Voz femenina latinoamericana · gratis" },
  { id: "es-MX-JorgeNeural", nombre: "Jorge · México (Neural)", detalle: "Voz masculina latinoamericana · gratis" },
  { id: "es-AR-ElenaNeural", nombre: "Elena · Argentina (Neural)", detalle: "Voz femenina natural de Argentina · gratis" },
  { id: "es-ES-ElviraNeural", nombre: "Elvira · España (Neural)", detalle: "Voz femenina natural de España · gratis" },
  { id: "local-sapi", nombre: "Windows Offline (Sin internet)", detalle: "Voz local SAPI5 · 100 % sin conexión" },
];

export type VelocidadVoz = "-15%" | "-10%" | "+0%" | "+10%" | "+20%";

export interface ConfigVozSalida {
  voz: string;
  velocidad: VelocidadVoz;
}

export interface ConfigSalidaVideollamada {
  activa: boolean;
  dispositivoId: string;
  escucharEnParlantes: boolean;
}

type AudioConSink = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

let ticket = 0;
let audioActual: HTMLAudioElement | null = null;
let audioMonitorActual: HTMLAudioElement | null = null;
let urlActual: string | null = null;
let servidorNoDisponibleHasta = 0;
const cacheAudioCliente = new Map<string, Blob>();
const enVueloAudio = new Map<string, Promise<Blob | null>>();
let configVoz: ConfigVozSalida = {
  voz: "es-CO-SalomeNeural",
  velocidad: "+0%",
};
let configVideollamada: ConfigSalidaVideollamada = {
  activa: false,
  dispositivoId: "",
  escucharEnParlantes: true,
};

export function configurarVozSalida(cfg: ConfigVozSalida): void {
  configVoz = { ...cfg };
}

export function configurarSalidaVideollamada(cfg: ConfigSalidaVideollamada): void {
  configVideollamada = { ...cfg };
}

export function obtenerSalidaVideollamada(): ConfigSalidaVideollamada {
  return { ...configVideollamada };
}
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
  cacheAudioCliente.clear();
  enVueloAudio.clear();
  configVoz = { voz: "es-CO-SalomeNeural", velocidad: "+0%" };
  configVideollamada = { activa: false, dispositivoId: "", escucharEnParlantes: true };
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
  if (audioMonitorActual) {
    audioMonitorActual.onended = null;
    audioMonitorActual.onerror = null;
    audioMonitorActual.pause();
    audioMonitorActual = null;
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

async function reproducir(
  blob: Blob,
  duracionEstimadaMs: number,
  alTerminar?: () => void,
  opciones?: { sinkId?: string; escucharEnParlantes?: boolean },
): Promise<void> {
  liberarAudio();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url) as AudioConSink;
  urlActual = url;
  audioActual = audio;

  const sink = opciones?.sinkId?.trim() ?? "";
  if (sink && typeof audio.setSinkId === "function") {
    await audio.setSinkId(sink);
  }

  let monitor: HTMLAudioElement | null = null;
  if (sink && sink !== "default" && opciones?.escucharEnParlantes) {
    monitor = new Audio(url);
    audioMonitorActual = monitor;
  }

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
  if (monitor) {
    void monitor.play().catch(() => undefined);
  }
}

function claveCacheVoz(texto: string): string {
  return `${configVoz.voz}|${configVoz.velocidad}|${texto}`;
}

function guardarEnCacheAudio(clave: string, blob: Blob): void {
  if (cacheAudioCliente.has(clave)) cacheAudioCliente.delete(clave);
  cacheAudioCliente.set(clave, blob);
  if (cacheAudioCliente.size > MAX_CACHE_AUDIO) {
    const primera = cacheAudioCliente.keys().next().value;
    if (primera !== undefined) cacheAudioCliente.delete(primera);
  }
}

async function obtenerBlobAudio(texto: string, forzarLocalSiFalla: boolean): Promise<Blob | null> {
  if (texto.length > MAX_TEXTO_VOZ) return null;
  const clave = claveCacheVoz(texto);
  const enCache = cacheAudioCliente.get(clave);
  if (enCache) return enCache;

  const existente = enVueloAudio.get(clave);
  if (existente) return existente;

  const tarea = (async (): Promise<Blob | null> => {
    // 1) Respeta primero la voz y velocidad seleccionadas en Ajustes (/voz/natural: Salomé/Gonzalo CO, Dalia MX, etc. o SAPI5 offline).
    try {
      const blob = await sintetizarVozNatural({
        texto,
        voz: configVoz.voz,
        velocidad: configVoz.velocidad,
      });
      guardarEnCacheAudio(clave, blob);
      return blob;
    } catch {
      // Si /voz/natural falló, intenta respaldo con /voz (Polly) o /voz/local.
    }

    // 2) Respaldo con Polly (/voz) solo si no está pausado por falta de credenciales y no se pidió modo offline puro.
    if (configVoz.voz !== "local-sapi" && Date.now() >= servidorNoDisponibleHasta) {
      try {
        const blob = await sintetizarVoz({ texto });
        guardarEnCacheAudio(clave, blob);
        return blob;
      } catch (e) {
        if (e instanceof ErrorApi && e.codigo === "voz_no_disponible") {
          servidorNoDisponibleHasta = Date.now() + PAUSA_SERVIDOR_MS;
        }
      }
    }

    if (forzarLocalSiFalla) {
      try {
        const blob = await sintetizarVozLocal({ texto });
        guardarEnCacheAudio(clave, blob);
        return blob;
      } catch {
        return null;
      }
    }
    return null;
  })();

  enVueloAudio.set(clave, tarea);
  try {
    return await tarea;
  } finally {
    enVueloAudio.delete(clave);
  }
}

/** Pre-descarga el audio en segundo plano apenas aparece la frase para que suene al instante (0 ms de espera). */
export function precargarVoz(texto: string): void {
  const limpio = texto.trim();
  if (!limpio || limpio.length > MAX_TEXTO_VOZ) return;
  const clave = claveCacheVoz(limpio);
  if (cacheAudioCliente.has(clave) || enVueloAudio.has(clave)) return;
  void obtenerBlobAudio(limpio, true).catch(() => undefined);
}

/** Prueba la voz neural elegida reproduciendo una frase natural en los parlantes (o en el micrófono virtual si está activo). */
export async function probarVozSalida(
  voz: string,
  velocidad: VelocidadVoz,
  texto = "Hola, ¿cómo estás? Así suena tu voz seleccionada en Iris.",
): Promise<void> {
  const blob = await sintetizarVozNatural({ texto, voz, velocidad });
  const usarSink = configVideollamada.activa && configVideollamada.dispositivoId.trim() !== "";
  await reproducir(
    blob,
    Math.max(5000, texto.length * 110),
    undefined,
    usarSink
      ? {
          sinkId: configVideollamada.dispositivoId,
          escucharEnParlantes: true,
        }
      : undefined,
  );
}

/**
 * Lee el texto en voz alta. Si «Modo videollamada» está activo con una salida virtual (ej. VB-CABLE),
 * sintetiza audio real (Polly o Windows SAPI offline) y lo envía por setSinkId directo a Meet/Teams/Zoom.
 */
export async function hablar(texto: string, alTerminar?: () => void): Promise<OrigenVoz> {
  const limpio = texto.trim();
  if (!limpio) {
    alTerminar?.();
    return "ninguna";
  }
  const mio = ++ticket;
  const usarVideollamada = configVideollamada.activa && configVideollamada.dispositivoId.trim() !== "";
  const blob = await obtenerBlobAudio(limpio, usarVideollamada);
  if (mio !== ticket) return "ninguna";

  if (blob) {
    try {
      await reproducir(
        blob,
        Math.max(5000, limpio.length * 110),
        alTerminar,
        usarVideollamada
          ? {
              sinkId: configVideollamada.dispositivoId,
              escucharEnParlantes: configVideollamada.escucharEnParlantes,
            }
          : undefined,
      );
      return usarVideollamada ? "videollamada" : "servidor";
    } catch {
      if (mio !== ticket) return "ninguna";
      liberarAudio();
      finalizarProteccionEco();
    }
  }

  if (hablarConNavegador(limpio, alTerminar)) return "navegador";
  alTerminar?.();
  return "ninguna";
}

/** Envía una frase de prueba directamente al dispositivo de salida elegido (ej. CABLE Input). */
export async function probarSalidaVideollamada(
  dispositivoId: string,
  escucharEnParlantes: boolean,
  texto = "Hola, esta es una prueba del micrófono virtual de Iris.",
): Promise<void> {
  const blob = await obtenerBlobAudio(texto, true);
  if (!blob) {
    throw new Error("No se pudo generar el audio local. Revisa que el servidor esté encendido.");
  }
  await reproducir(blob, Math.max(5000, texto.length * 110), undefined, {
    sinkId: dispositivoId,
    escucharEnParlantes,
  });
}

export function detenerVoz(): void {
  ticket += 1;
  liberarAudio();
  if (vozDisponible()) window.speechSynthesis.cancel();
  if (temporizadorSeguridadHabla !== null) {
    globalThis.clearTimeout(temporizadorSeguridadHabla);
    temporizadorSeguridadHabla = null;
  }
  const estabaActivo = hablandoActivo;
  hablandoActivo = false;
  // Ventana breve tras cancelar manualmente con Esc para volver a hablar casi de inmediato.
  silencioPostHablaHasta = Date.now() + 250;
  if (estabaActivo) emitirEstadoHabla(false);
}
