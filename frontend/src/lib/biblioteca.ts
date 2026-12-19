// Tarea 5 · spec frontend-app · filtros y conteos de la Biblioteca.
import type { Mosaico, PestanaBiblioteca } from "../types";
import { normalizar } from "./texto";

export const PESTANAS: { id: PestanaBiblioteca; nombre: string }[] = [
  { id: "todas", nombre: "Todas" },
  { id: "senas", nombre: "Señas" },
  { id: "atajos", nombre: "Atajos" },
];

/** Aplica la pestaña activa y la búsqueda (por glosa o significado, sin tildes). */
export function filtrarMosaicos(mosaicos: Mosaico[], pestana: PestanaBiblioteca, consulta: string): Mosaico[] {
  const buscado = normalizar(consulta);
  return mosaicos.filter((m) => {
    const cumplePestana =
      pestana === "todas" ||
      (pestana === "senas" && m.tipo === "sena") ||
      (pestana === "atajos" && m.tipo === "atajo");
    if (!cumplePestana) return false;
    if (!buscado) return true;
    return normalizar(m.glosa).includes(buscado) || normalizar(m.subtitulo).includes(buscado);
  });
}

export interface ResumenBiblioteca {
  total: number;
}

/**
 * Cuenta solo señas (los atajos no son vocabulario de LSC) y suma las que no caben en la cuadrícula de ejemplo.
 * La validación comunitaria (validadas / pendientes) quedó para trabajo futuro: toda seña guardada es reconocible.
 */
export function resumenBiblioteca(mosaicos: Mosaico[], ocultas = 0): ResumenBiblioteca {
  return { total: mosaicos.filter((m) => m.tipo === "sena").length + ocultas };
}

export function textoResumen(r: ResumenBiblioteca): string {
  return `${r.total} ${r.total === 1 ? "seña" : "señas"}`;
}
