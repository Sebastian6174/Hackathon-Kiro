// Tarea 5 · spec frontend-app · filtros y conteos de la Biblioteca.
import type { Mosaico, PestanaBiblioteca } from "../types";
import { normalizar } from "./texto";

export const PESTANAS: { id: PestanaBiblioteca; nombre: string }[] = [
  { id: "todas", nombre: "Todas" },
  { id: "validadas", nombre: "Validadas" },
  { id: "pendientes", nombre: "Pendientes" },
  { id: "atajos", nombre: "Atajos" },
];

/** Aplica la pestaña activa y la búsqueda (por glosa o significado, sin tildes). */
export function filtrarMosaicos(mosaicos: Mosaico[], pestana: PestanaBiblioteca, consulta: string): Mosaico[] {
  const buscado = normalizar(consulta);
  return mosaicos.filter((m) => {
    const cumplePestana =
      pestana === "todas" ||
      (pestana === "validadas" && m.tipo === "sena" && m.estado === "validada") ||
      (pestana === "pendientes" && m.tipo === "sena" && m.estado === "pendiente") ||
      (pestana === "atajos" && m.tipo === "atajo");
    if (!cumplePestana) return false;
    if (!buscado) return true;
    return normalizar(m.glosa).includes(buscado) || normalizar(m.subtitulo).includes(buscado);
  });
}

export interface ResumenBiblioteca {
  total: number;
  validadas: number;
  pendientes: number;
}

/** Cuenta solo señas (los atajos no son vocabulario de LSC) y suma las que no caben en la cuadrícula de ejemplo. */
export function resumenBiblioteca(
  mosaicos: Mosaico[],
  ocultas: { validadas: number; pendientes: number },
): ResumenBiblioteca {
  const senas = mosaicos.filter((m) => m.tipo === "sena");
  const validadas = senas.filter((m) => m.estado === "validada").length + ocultas.validadas;
  const pendientes = senas.filter((m) => m.estado === "pendiente").length + ocultas.pendientes;
  return { total: validadas + pendientes, validadas, pendientes };
}

export function textoResumen(r: ResumenBiblioteca): string {
  return `${r.total} señas · ${r.validadas} validadas · ${r.pendientes} pendientes`;
}
