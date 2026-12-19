// Tarea 15 · spec frontend-app · lógica pura que conecta las pantallas con el backend real:
// categoría → dominio, glosas, mensajes de error en español y mosaicos de la Biblioteca.
import { ErrorApi } from "../api/client";
import type { Sena } from "../api/types";
import type { Mosaico } from "../types";
import { normalizar } from "./texto";

/** Mismo patrón que Glosa en contracts/openapi.yaml. */
export const PATRON_GLOSA = /^[A-ZÁÉÍÓÚÜÑ0-9_-]{1,40}$/;

/** «Cita médica» → `cita_medica`; «Números» → `numeros`. */
export function dominioDeCategoria(categoria: string): string {
  return normalizar(categoria).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/** `cita_medica` → «Cita medica» como respaldo legible para dominios que no están en la lista. */
export function etiquetaDeDominio(dominio: string, categorias: readonly string[]): string {
  const conocida = categorias.find((c) => dominioDeCategoria(c) === dominio);
  if (conocida) return conocida;
  const texto = dominio.replace(/_/g, " ").trim();
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Mayúsculas y guion bajo en lugar de espacios, como pide el contrato. */
export function normalizarGlosa(texto: string): string {
  return texto.trim().replace(/\s+/g, "_").toUpperCase();
}

export function glosaValida(glosa: string): boolean {
  return PATRON_GLOSA.test(glosa);
}

/** Lista de glosas de la frase en curso; `GLOSAS_MAXIMAS` es el máximo de POST /frase. */
export const GLOSAS_MAXIMAS = 20;

export function agregarGlosa(glosas: readonly string[], nueva: string): string[] {
  if (glosas.length >= GLOSAS_MAXIMAS) return [...glosas];
  return [...glosas, nueva];
}

/** Mejor candidato de un resultado «reconocida»; null si es «desconocida» o no hay candidatos. */
export function mejorCandidato<T extends { confianza: number }>(estado: string, candidatos: readonly T[]): T | null {
  if (estado !== "reconocida" || candidatos.length === 0) return null;
  return candidatos.reduce((mejor, c) => (c.confianza > mejor.confianza ? c : mejor));
}

const MENSAJES_POR_CODIGO: Record<string, string> = {
  secuencia_corta: "La seña fue muy corta, repítela.",
  grabacion_corta: "Una de las muestras fue muy corta. Grábala otra vez.",
  grabaciones_insuficientes: "Faltan muestras: graba las 5 antes de guardar.",
  glosa_invalida: "La glosa solo puede tener letras, números, guion y guion bajo (hasta 40).",
  peticion_invalida: "El servidor no entendió los datos enviados. Inténtalo de nuevo.",
  sena_duplicada: "Ya enseñaste esta seña.",
  validacion_repetida: "Ya validaste esta seña.",
  autovalidacion: "No puedes validar tu propia seña. Debe validarla otra persona.",
  sena_no_encontrada: "No encontramos esa seña.",
  usuario_requerido: "Falta el identificador de usuario.",
  almacen_no_disponible: "El almacén de señas no está disponible. Revisa que Qdrant esté encendido.",
  sin_conexion: "No pudimos conectar con el servidor. Revisa que esté encendido e inténtalo de nuevo.",
  tiempo_agotado: "El servidor tardó demasiado en responder. Inténtalo de nuevo.",
};

/** Mensaje en español para mostrar; prefiere el del código conocido y luego el que manda el servidor. */
export function mensajeDeError(error: unknown, porDefecto = "Algo salió mal. Inténtalo de nuevo."): string {
  if (error instanceof ErrorApi) return MENSAJES_POR_CODIGO[error.codigo] ?? (error.message || porDefecto);
  return porDefecto;
}

/** El backend no respondió: se muestra «Reintentar» en lugar de datos. */
export function esFalloDeConexion(error: unknown): boolean {
  return error instanceof ErrorApi && (error.codigo === "sin_conexion" || error.codigo === "tiempo_agotado" || error.estado === 503);
}

/** Una seña del backend como mosaico de la Biblioteca. */
export function senaAMosaico(sena: Sena, categorias: readonly string[]): Mosaico {
  const validada = sena.estado === "validada";
  const dominio = etiquetaDeDominio(sena.dominio, categorias);
  const subtitulo = validada
    ? dominio
    : `${dominio} · ${sena.validaciones} de 2 validaciones`;
  return { id: sena.id, glosa: sena.glosa, subtitulo, tipo: "sena", estado: sena.estado, validaciones: sena.validaciones };
}

/** Señas reales primero y después los atajos locales. */
export function combinarMosaicos(senas: readonly Sena[], atajos: readonly Mosaico[], categorias: readonly string[]): Mosaico[] {
  return [...senas.map((s) => senaAMosaico(s, categorias)), ...atajos.filter((m) => m.tipo === "atajo")];
}
