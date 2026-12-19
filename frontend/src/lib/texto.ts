// Tarea 5 · spec frontend-app · utilidades de texto en español de Colombia.

/** Quita tildes y pasa a minúsculas para comparar textos al buscar. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

/** 0.94 → "0,94" (coma decimal, como en el diseño). */
export function formatearDecimal(valor: number): string {
  return valor.toFixed(2).replace(".", ",");
}

/** 0.91 → "91 %" (con espacio antes del signo, como en el diseño). */
export function formatearPorcentaje(valor: number): string {
  return `${Math.round(valor * 100)} %`;
}

export function textoUsos(usos: number): string {
  return `${usos} ${usos === 1 ? "uso" : "usos"}`;
}

/** Hora local en formato 24 h, "14:05". */
export function horaCorta(fecha: Date = new Date()): string {
  return fecha.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** "Traer al frente" → "traer al frente". */
export function minusculaInicial(texto: string): string {
  return texto.charAt(0).toLowerCase() + texto.slice(1);
}

/** Dominio de una URL para mostrarlo corto ("meet.google.com"); si no es válida devuelve el texto tal cual. */
export function dominioDe(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
