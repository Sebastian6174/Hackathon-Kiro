// Biblioteca independiente de flujos reutilizables, caché del borrador del editor y registro local de ejecuciones.
// Permite separar completamente los flujos/tareas de los gestos y comandos de voz.
import type { EstadoFlujo } from "../types";
import { listarAccionesEscritorio } from "./escritorio";

export interface FlujoGuardado {
  id: string;
  nombre: string;
  flujo: EstadoFlujo;
  actualizado: string;
}

export interface BorradorFlujo {
  flujoId: string | null;
  nombre: string;
  gestoId: string;
  flujo: EstadoFlujo;
}

export interface EntradaActividadLocal {
  id: string;
  estado: "ejecutada" | "fallida";
  nombre: string;
  detalle: string;
  hora: string;
}

const CLAVE_FLUJOS = "senas-vivas.flujos-guardados.v1";
const CLAVE_MIGRADO = "senas-vivas.flujos-migrados.v1";
const CLAVE_BORRADOR = "senas-vivas.flujo-borrador.v1";
const CLAVE_ACTIVIDAD = "senas-vivas.actividad-local.v1";

function clonar<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

function crearIdFlujo(): string {
  return `flujo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Importa una sola vez los flujos que ya existían atados a gestos/voz antes de la biblioteca independiente. */
function migrarFlujosPreviosSiFalta(actuales: FlujoGuardado[]): FlujoGuardado[] {
  try {
    if (window.localStorage.getItem(CLAVE_MIGRADO) === "1") return actuales;
    const acciones = listarAccionesEscritorio();
    const existentes = [...actuales];
    let huboCambios = false;
    for (const [clave, acc] of Object.entries(acciones)) {
      if (acc.tipo !== "flujo") continue;
      const pasos = acc.flujo.nodos.filter((n) => n.plantilla !== "gesto").length;
      if (pasos === 0) continue;
      const nombre = acc.nombre.trim() || `Flujo (${clave.slice(0, 6)})`;
      const yaEsta = existentes.some(
        (f) => f.nombre === nombre && f.flujo.nodos.length === acc.flujo.nodos.length,
      );
      if (!yaEsta) {
        existentes.push({
          id: crearIdFlujo(),
          nombre,
          flujo: clonar(acc.flujo),
          actualizado: new Date().toISOString(),
        });
        huboCambios = true;
      }
    }
    if (huboCambios) {
      window.localStorage.setItem(CLAVE_FLUJOS, JSON.stringify(existentes));
    }
    window.localStorage.setItem(CLAVE_MIGRADO, "1");
    return existentes;
  } catch {
    return actuales;
  }
}

export function listarFlujosGuardados(): FlujoGuardado[] {
  try {
    const crudo = window.localStorage.getItem(CLAVE_FLUJOS);
    const parsed = crudo ? (JSON.parse(crudo) as FlujoGuardado[]) : [];
    const base = Array.isArray(parsed) ? parsed : [];
    return migrarFlujosPreviosSiFalta(base);
  } catch {
    return [];
  }
}

export function obtenerFlujoGuardado(id: string): FlujoGuardado | null {
  return listarFlujosGuardados().find((f) => f.id === id) ?? null;
}

export function guardarFlujoGuardado(entrada: {
  id?: string | null;
  nombre: string;
  flujo: EstadoFlujo;
}): FlujoGuardado {
  const lista = listarFlujosGuardados();
  const nombre = entrada.nombre.trim().slice(0, 60) || "Flujo sin nombre";
  const ahora = new Date().toISOString();
  const existenteIdx = entrada.id ? lista.findIndex((f) => f.id === entrada.id) : -1;

  const registro: FlujoGuardado = {
    id: existenteIdx >= 0 ? lista[existenteIdx]!.id : crearIdFlujo(),
    nombre,
    flujo: clonar(entrada.flujo),
    actualizado: ahora,
  };

  const nueva =
    existenteIdx >= 0
      ? [registro, ...lista.filter((_, i) => i !== existenteIdx)]
      : [registro, ...lista];

  window.localStorage.setItem(CLAVE_FLUJOS, JSON.stringify(nueva));
  return registro;
}

export function eliminarFlujoGuardado(id: string): void {
  try {
    const lista = listarFlujosGuardados().filter((f) => f.id !== id);
    window.localStorage.setItem(CLAVE_FLUJOS, JSON.stringify(lista));
  } catch {
    /* ignorar */
  }
}

export function leerBorradorFlujo(): BorradorFlujo | null {
  try {
    const crudo = window.localStorage.getItem(CLAVE_BORRADOR);
    if (!crudo) return null;
    const p = JSON.parse(crudo) as Partial<BorradorFlujo>;
    if (!p || !p.flujo || !Array.isArray(p.flujo.nodos) || !Array.isArray(p.flujo.conexiones)) {
      return null;
    }
    return {
      flujoId: typeof p.flujoId === "string" ? p.flujoId : null,
      nombre: typeof p.nombre === "string" ? p.nombre : "Nuevo flujo",
      gestoId: typeof p.gestoId === "string" ? p.gestoId : "",
      flujo: p.flujo,
    };
  } catch {
    return null;
  }
}

export function guardarBorradorFlujo(borrador: BorradorFlujo): void {
  try {
    window.localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(borrador));
  } catch {
    /* ignorar */
  }
}

export function limpiarBorradorFlujo(): void {
  try {
    window.localStorage.removeItem(CLAVE_BORRADOR);
  } catch {
    /* ignorar */
  }
}

export function listarActividadLocal(): EntradaActividadLocal[] {
  try {
    const crudo = window.localStorage.getItem(CLAVE_ACTIVIDAD);
    if (!crudo) return [];
    const parsed = JSON.parse(crudo) as EntradaActividadLocal[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function registrarActividadLocal(entrada: Omit<EntradaActividadLocal, "id" | "hora">): EntradaActividadLocal[] {
  const ahora = new Date();
  const hora = ahora.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
  const item: EntradaActividadLocal = {
    id: `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    estado: entrada.estado,
    nombre: entrada.nombre,
    detalle: entrada.detalle,
    hora,
  };
  const nueva = [item, ...listarActividadLocal()].slice(0, 14);
  try {
    window.localStorage.setItem(CLAVE_ACTIVIDAD, JSON.stringify(nueva));
  } catch {
    /* ignorar */
  }
  return nueva;
}
