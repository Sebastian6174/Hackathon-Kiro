// Tarea 8 · spec frontend-app · resumen legible de un atajo para la vista previa de "Nuevo atajo".
import { dominioDe, minusculaInicial } from "./texto";

export interface ResumenAtajo {
  /** Frase corta que cuenta qué pasará al hacer el gesto. */
  frase: string;
  /** Pasos numerados que se ejecutan. */
  pasos: string[];
}

export function resumenAplicacion(entrada: {
  gesto: string;
  aplicacion: string;
  argumentos: string;
  siAbierta: string;
}): ResumenAtajo {
  const pasos = [`Abrir ${entrada.aplicacion}`];
  if (entrada.argumentos.trim()) pasos.push(`Carpeta ${entrada.argumentos.trim()}`);
  pasos.push(`Si ya está abierta, ${minusculaInicial(entrada.siAbierta)}`);
  return { frase: `Al hacer «${entrada.gesto}», se abre ${entrada.aplicacion}.`, pasos };
}

export function resumenNavegador(entrada: {
  gesto: string;
  navegador: string;
  perfil: string;
  urls: string[];
}): ResumenAtajo {
  const urls = entrada.urls.map((u) => u.trim()).filter(Boolean);
  const abrir = entrada.perfil ? `Abrir ${entrada.navegador} · perfil ${entrada.perfil}` : `Abrir ${entrada.navegador}`;
  const pasos = [abrir, ...urls.map((u, i) => `Pestaña ${i + 1} · ${dominioDe(u)}`)];
  const paginas = urls.length === 1 ? "1 página" : `${urls.length} páginas`;
  return { frase: `Al hacer «${entrada.gesto}», se abren ${paginas} en ${entrada.navegador}.`, pasos };
}

export function resumenSimple(entrada: { gesto: string; accion: string; valor: string }): ResumenAtajo {
  const valor = entrada.valor.trim() || "(sin definir)";
  return {
    frase: `Al hacer «${entrada.gesto}», ${minusculaInicial(entrada.accion)}.`,
    pasos: [`${entrada.accion}: ${valor}`],
  };
}
