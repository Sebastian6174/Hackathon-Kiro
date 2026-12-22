// Utilidades para descubrir y seleccionar dispositivos de salida de audio (ej. CABLE Input de VB-CABLE)
// para enviar la voz sintetizada hacia Google Meet, Microsoft Teams, Zoom o Discord.

export interface DispositivoSalidaAudio {
  id: string;
  etiqueta: string;
  esCableVirtual: boolean;
}

const PATRONES_VIRTUAL = [
  "cable input",
  "vb-audio",
  "voicemeeter",
  "virtual cable",
  "virtual audio",
  "blackhole",
  "soundflower",
  "vac ",
];

export function esDispositivoVirtual(etiqueta: string): boolean {
  const baja = etiqueta.toLowerCase();
  return PATRONES_VIRTUAL.some((p) => baja.includes(p));
}

export function soportaEnrutamientoSalida(): boolean {
  return (
    typeof HTMLMediaElement !== "undefined" &&
    typeof (HTMLMediaElement.prototype as HTMLMediaElement & { setSinkId?: unknown }).setSinkId === "function"
  );
}

/** Enumera salidas de audio reales y virtuales del sistema, priorizando cables virtuales (VB-CABLE) al inicio. */
export async function listarSalidasAudio(): Promise<DispositivoSalidaAudio[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return [];
  const lista = await navigator.mediaDevices.enumerateDevices();
  const salidas = lista
    .filter((d) => d.kind === "audiooutput" && d.deviceId !== "" && d.deviceId !== "communications")
    .map((d, i) => {
      const etiqueta = d.label.trim() || (d.deviceId === "default" ? "Parlantes predeterminados" : `Salida de audio ${i + 1}`);
      return {
        id: d.deviceId,
        etiqueta,
        esCableVirtual: esDispositivoVirtual(etiqueta),
      };
    });

  // Deduplicar por id y poner primero los cables virtuales detectados.
  const vistos = new Set<string>();
  const unicas: DispositivoSalidaAudio[] = [];
  for (const s of salidas) {
    if (vistos.has(s.id)) continue;
    vistos.add(s.id);
    unicas.push(s);
  }
  unicas.sort((a, b) => Number(b.esCableVirtual) - Number(a.esCableVirtual));
  return unicas;
}

/** Solicita brevemente permiso de audio para que Chromium/WebView2 revele los nombres reales de los dispositivos. */
export async function solicitarPermisoSalidasAudio(): Promise<DispositivoSalidaAudio[]> {
  if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      // Si niega permiso, igual enumeramos lo disponible.
    }
  }
  return listarSalidasAudio();
}
