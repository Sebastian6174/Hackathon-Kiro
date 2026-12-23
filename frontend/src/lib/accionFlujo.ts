// Tarea 15 · spec frontend-app · convierte los pasos de los editores de flujo en una acción `pipeline` de la lista blanca.
// Solo existen pasos de texto (en pantalla o en voz) y de URL https; el resto se marca «No disponible» y no se envía.
import type { AccionPipeline, PasoPipeline } from "../api/types";

export const MAX_PASOS_PIPELINE = 5;
export const ETIQUETA_NO_DISPONIBLE = "No disponible";

type Clave = "url" | "texto" | "voz";

/** Tipos de paso (lista) y plantillas de nodo (lienzo) que la lista blanca sí admite. */
const CLAVES: Record<string, Clave> = {
  enlace: "url",
  "abrir-url": "url",
  texto: "texto",
  escribir: "texto",
  notificacion: "texto",
  voz: "voz",
  hablar: "voz",
};

export function esDisponible(clave: string): boolean {
  return clave in CLAVES;
}

/** Quita las comillas «» o "" con las que se muestran los textos de ejemplo. */
export function limpiarTexto(valor: string): string {
  const texto = valor.trim();
  let inicio = 0;
  let fin = texto.length;
  while (inicio < fin && '«"“'.includes(texto.charAt(inicio))) inicio += 1;
  while (fin > inicio && '»"”'.includes(texto.charAt(fin - 1))) fin -= 1;
  return texto.slice(inicio, fin).trim().slice(0, 500);
}

/** Paso del contrato o null si el tipo no está permitido o el valor no sirve (texto vacío, URL que no es https). */
export function pasoDeEntrada(clave: string, valor: string): PasoPipeline | null {
  const tipo = CLAVES[clave];
  if (tipo === undefined) return null;
  if (tipo === "url") {
    const url = valor.trim();
    return /^https:\/\/\S+$/i.test(url) && url.length <= 2000 ? { tipo: "url", url } : null;
  }
  const texto = limpiarTexto(valor);
  return texto === "" ? null : { tipo: "texto", texto, modo: tipo === "voz" ? "voz" : "pantalla_grande" };
}

export interface PipelineArmado {
  accion: AccionPipeline | null;
  /** Pasos que no se enviaron (tipo no disponible o valor inválido). */
  omitidos: number;
}

export function armarPipeline(entradas: { clave: string; valor: string }[], nombre?: string): PipelineArmado {
  const pasos: PasoPipeline[] = [];
  let omitidos = 0;
  for (const e of entradas) {
    const paso = pasoDeEntrada(e.clave, e.valor);
    if (paso && pasos.length < MAX_PASOS_PIPELINE) pasos.push(paso);
    else omitidos += 1;
  }
  if (pasos.length === 0) return { accion: null, omitidos };
  const accion: AccionPipeline = { tipo: "pipeline", pasos };
  if (nombre) accion.nombre = nombre.slice(0, 40);
  return { accion, omitidos };
}
