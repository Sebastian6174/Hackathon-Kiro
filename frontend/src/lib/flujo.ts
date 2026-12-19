// Tarea 8 · spec frontend-app · lógica pura de los editores de flujo (lista de pasos y lienzo de nodos).
import type { ConexionFlujo, EstadoFlujo, NodoFlujo, PasoFlujo, PlantillaNodo, PlantillaPaso } from "../types";

export const ANCHO_NODO = 200;
export const ALTO_NODO = 56;
export const SEPARACION_VERTICAL = 96;

// ------------------------------------------------------------------ lista de pasos
export function crearPaso(plantilla: PlantillaPaso, id: string): PasoFlujo {
  return {
    id,
    tipo: plantilla.tipo,
    rotulo: plantilla.rotulo,
    titulo: plantilla.tituloPorDefecto,
    detalle: plantilla.detallePorDefecto,
  };
}

export function agregarPaso(pasos: PasoFlujo[], plantilla: PlantillaPaso, id: string): PasoFlujo[] {
  return [...pasos, crearPaso(plantilla, id)];
}

export function quitarPaso(pasos: PasoFlujo[], id: string): PasoFlujo[] {
  return pasos.filter((p) => p.id !== id);
}

// ------------------------------------------------------------------ lienzo de nodos
interface OpcionesAgregarNodo {
  /** Posición exacta en el lienzo; si falta, el nodo va debajo del más bajo. */
  posicion?: { x: number; y: number };
  /** Nodo desde el cual se conecta el nuevo. */
  desdeId?: string;
}

export function agregarNodo(
  estado: EstadoFlujo,
  plantilla: PlantillaNodo,
  id: string,
  { posicion, desdeId }: OpcionesAgregarNodo = {},
): EstadoFlujo {
  const masBajo = estado.nodos.reduce((max, n) => Math.max(max, n.y), -SEPARACION_VERTICAL + 40);
  const nodo: NodoFlujo = {
    id,
    plantilla: plantilla.id,
    tipo: plantilla.categoria === "Disparador" ? "Disparador · gesto" : plantilla.nombre,
    titulo: "Sin configurar",
    x: posicion ? Math.max(0, Math.round(posicion.x)) : 174,
    y: posicion ? Math.max(0, Math.round(posicion.y)) : masBajo + SEPARACION_VERTICAL,
  };
  const origenValido = desdeId !== undefined && estado.nodos.some((n) => n.id === desdeId);
  const conexiones: ConexionFlujo[] = origenValido
    ? [...estado.conexiones, { desde: desdeId, hacia: id }]
    : estado.conexiones;
  return { nodos: [...estado.nodos, nodo], conexiones };
}

export function moverNodo(estado: EstadoFlujo, id: string, x: number, y: number): EstadoFlujo {
  return {
    ...estado,
    nodos: estado.nodos.map((n) => (n.id === id ? { ...n, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) } : n)),
  };
}

export function renombrarNodo(estado: EstadoFlujo, id: string, titulo: string): EstadoFlujo {
  return { ...estado, nodos: estado.nodos.map((n) => (n.id === id ? { ...n, titulo } : n)) };
}

/** Quita el nodo y toda conexión que lo toque. */
export function eliminarNodo(estado: EstadoFlujo, id: string): EstadoFlujo {
  return {
    nodos: estado.nodos.filter((n) => n.id !== id),
    conexiones: estado.conexiones.filter((c) => c.desde !== id && c.hacia !== id),
  };
}

export interface RutaConexion {
  d: string;
  medio: { x: number; y: number };
}

/** Curva desde el puerto inferior del origen hasta el puerto superior del destino. */
export function rutaConexion(desde: NodoFlujo, hacia: NodoFlujo): RutaConexion {
  const sx = desde.x + ANCHO_NODO / 2;
  const sy = desde.y + ALTO_NODO;
  const ex = hacia.x + ANCHO_NODO / 2;
  const ey = hacia.y;
  const dy = Math.max(24, Math.abs(ey - sy) / 2);
  return {
    d: `M ${sx} ${sy} C ${sx} ${sy + dy}, ${ex} ${ey - dy}, ${ex} ${ey}`,
    medio: { x: (sx + ex) / 2, y: (sy + ey) / 2 },
  };
}

// ------------------------------------------------------------ lienzo y arrastre desde la paleta
export const MARGEN_LIENZO = 120;
export const UMBRAL_ARRASTRE_PX = 5;

/** El puntero se movió lo bastante para considerar que es un arrastre y no un clic. */
export function superaUmbralArrastre(x0: number, y0: number, x1: number, y1: number): boolean {
  return Math.hypot(x1 - x0, y1 - y0) >= UMBRAL_ARRASTRE_PX;
}

/** Tamaño del contenido del lienzo: el área visible (ya dividida por el zoom) o el extremo de los nodos más un margen. */
export function dimensionesLienzo(
  nodos: NodoFlujo[],
  visible: { ancho: number; alto: number },
  zoom: number,
): { ancho: number; alto: number } {
  const extremoX = nodos.reduce((m, n) => Math.max(m, n.x + ANCHO_NODO), 0) + MARGEN_LIENZO;
  const extremoY = nodos.reduce((m, n) => Math.max(m, n.y + ALTO_NODO), 0) + MARGEN_LIENZO;
  return {
    ancho: Math.ceil(Math.max(visible.ancho / zoom, extremoX)),
    alto: Math.ceil(Math.max(visible.alto / zoom, extremoY)),
  };
}

/** Convierte una posición de pantalla en coordenadas del contenido, con scroll y zoom. */
export function posicionEnLienzo(
  clienteX: number,
  clienteY: number,
  caja: { left: number; top: number },
  scroll: { x: number; y: number },
  zoom: number,
): { x: number; y: number } {
  return {
    x: (clienteX - caja.left + scroll.x) / zoom - ANCHO_NODO / 2,
    y: (clienteY - caja.top + scroll.y) / zoom - ALTO_NODO / 2,
  };
}
