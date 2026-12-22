// Filtros de cámara en tiempo real (brillo, contraste y saturación) para mejorar la iluminación
// tanto en la vista previa / Cámara Virtual como en los píxeles que recibe MediaPipe para detectar manos.

export type PresetCamara = "natural" | "poca_luz" | "contraluz" | "estudio" | "personalizado";

export interface FiltrosCamara {
  preset: PresetCamara;
  /** Porcentaje 70..160 (100 = original). */
  brillo: number;
  /** Porcentaje 80..150 (100 = original). */
  contraste: number;
  /** Porcentaje 70..150 (100 = original). */
  saturacion: number;
}

export interface DefinicionPresetCamara {
  id: Exclude<PresetCamara, "personalizado">;
  nombre: string;
  descripcion: string;
  valores: Omit<FiltrosCamara, "preset">;
}

export const PRESETS_CAMARA: readonly DefinicionPresetCamara[] = [
  {
    id: "natural",
    nombre: "Natural",
    descripcion: "Imagen original de tu cámara sin ajustes.",
    valores: { brillo: 100, contraste: 100, saturacion: 100 },
  },
  {
    id: "poca_luz",
    nombre: "Poca luz",
    descripcion: "Sube brillo y contraste para cuartos oscuros y mejora el seguimiento de manos.",
    valores: { brillo: 132, contraste: 118, saturacion: 110 },
  },
  {
    id: "contraluz",
    nombre: "Contraluz",
    descripcion: "Recupera detalle en las manos cuando tienes una ventana o luz detrás.",
    valores: { brillo: 122, contraste: 130, saturacion: 108 },
  },
  {
    id: "estudio",
    nombre: "Estudio HD",
    descripcion: "Iluminación balanceada y color nítido ideal para videollamadas.",
    valores: { brillo: 110, contraste: 115, saturacion: 114 },
  },
];

export const FILTROS_CAMARA_DEFECTO: FiltrosCamara = {
  preset: "natural",
  brillo: 100,
  contraste: 100,
  saturacion: 100,
};

export function filtrosDesdePreset(preset: Exclude<PresetCamara, "personalizado">): FiltrosCamara {
  const def = PRESETS_CAMARA.find((p) => p.id === preset) ?? PRESETS_CAMARA[0]!;
  return { preset: def.id, ...def.valores };
}

export function esFiltroCamaraActivo(f: FiltrosCamara): boolean {
  return f.brillo !== 100 || f.contraste !== 100 || f.saturacion !== 100;
}

/** Construye la cadena CSS/Canvas `filter` equivalente (o `"none"` si está en valores originales). */
export function construirCssFilter(f: FiltrosCamara): string {
  if (!esFiltroCamaraActivo(f)) return "none";
  const b = Math.max(70, Math.min(160, Math.round(f.brillo))) / 100;
  const c = Math.max(80, Math.min(150, Math.round(f.contraste))) / 100;
  const s = Math.max(70, Math.min(150, Math.round(f.saturacion))) / 100;
  return `brightness(${b.toFixed(2)}) contrast(${c.toFixed(2)}) saturate(${s.toFixed(2)})`;
}

/**
 * Si hay un filtro de iluminación/contraste activo, procesa el cuadro actual en un canvas auxiliar (≤640 px)
 * acelerado por GPU para que MediaPipe reciba una imagen más clara; si no, devuelve el `<video>` directo.
 */
export function obtenerFuenteFiltrada(
  video: HTMLVideoElement,
  canvasAux: HTMLCanvasElement | null,
  filtros?: FiltrosCamara,
): HTMLVideoElement | HTMLCanvasElement {
  if (!filtros || !esFiltroCamaraActivo(filtros) || !canvasAux) return video;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw <= 0 || vh <= 0) return video;

  const escala = vw > 640 ? 640 / vw : 1;
  const cw = Math.max(160, Math.round(vw * escala));
  const ch = Math.max(120, Math.round(vh * escala));
  if (canvasAux.width !== cw || canvasAux.height !== ch) {
    canvasAux.width = cw;
    canvasAux.height = ch;
  }
  const ctx = canvasAux.getContext("2d", { willReadFrequently: false });
  if (!ctx) return video;

  ctx.filter = construirCssFilter(filtros);
  ctx.drawImage(video, 0, 0, cw, ch);
  ctx.filter = "none";
  return canvasAux;
}
