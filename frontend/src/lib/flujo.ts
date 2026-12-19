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
