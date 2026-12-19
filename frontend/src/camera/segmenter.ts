// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Segmentador puro de señas: por botón (iniciar/terminar) o por pausa de 600 ms sin manos.
// Descarta segmentos con menos cuadros con manos que el mínimo del backend (backend/lsc/comun.py: MIN_CUADROS_CON_MANOS = 8).
import type { Cuadro, Secuencia } from "../api/types";

export type ModoSegmentacion = "boton" | "pausa";
export type MotivoDescarte = "corto";

/** Mismo valor que MIN_CUADROS_CON_MANOS en backend/lsc/comun.py. Si cambia allá, cambia aquí. */
export const MIN_CUADROS_CON_MANOS = 8;
export const PAUSA_MS = 600;
export const MAX_DURACION_MS = 6000;
/** Máximo de cuadros que acepta el contrato en una Secuencia. */
export const MAX_CUADROS = 300;

export interface OpcionesSegmentador {
  modo: ModoSegmentacion;
  minCuadrosConManos?: number;
  pausaMs?: number;
  maxDuracionMs?: number;
  maxCuadros?: number;
}

export interface Segmentador {
  /** Modo botón: empieza a acumular cuadros. En modo pausa no hace nada. */
  iniciar: () => void;
  /** Modo botón: cierra el segmento y lo entrega o lo descarta. */
  terminar: () => void;
  /** Recibe un cuadro nuevo, en orden de tiempo. */
  procesar: (cuadro: Cuadro) => void;
  cambiarModo: (modo: ModoSegmentacion) => void;
  /** Abandona el segmento en curso sin entregarlo. */
  reiniciar: () => void;
  readonly grabando: boolean;
  readonly modo: ModoSegmentacion;
}

export function tieneManos(cuadro: Cuadro): boolean {
  return cuadro.mano_izquierda !== null || cuadro.mano_derecha !== null;
}

export function contarCuadrosConManos(cuadros: readonly Cuadro[]): number {
  return cuadros.reduce((n, c) => n + (tieneManos(c) ? 1 : 0), 0);
}

/** Crea el segmentador. `alSegmento` recibe cada secuencia válida; `alDescartar` los segmentos cortos. */
export function crearSegmentador(
  opciones: OpcionesSegmentador,
  alSegmento: (secuencia: Secuencia) => void,
  alDescartar?: (motivo: MotivoDescarte) => void,
): Segmentador {
  const minManos = opciones.minCuadrosConManos ?? MIN_CUADROS_CON_MANOS;
  const pausaMs = opciones.pausaMs ?? PAUSA_MS;
  const maxDuracionMs = opciones.maxDuracionMs ?? MAX_DURACION_MS;
  const maxCuadros = Math.min(opciones.maxCuadros ?? MAX_CUADROS, MAX_CUADROS);

  let modo = opciones.modo;
  let abierto = false;
  let cuadros: Cuadro[] = [];
  let ultimoConManosMs = 0;
  // Tras cortar por límite en modo pausa, se espera a que bajen las manos para no abrir otro segmento enseguida.
  let esperandoSinManos = false;

  function vaciar(): void {
    abierto = false;
    cuadros = [];
  }

  function cerrar(recortarFinal: boolean): void {
    let finales = cuadros;
    vaciar();
    if (recortarFinal) {
      let fin = finales.length;
      while (fin > 0 && !tieneManos(finales[fin - 1] as Cuadro)) fin -= 1;
      finales = finales.slice(0, fin);
    }
    if (contarCuadrosConManos(finales) < minManos) {
      alDescartar?.("corto");
      return;
    }
    const base = finales[0]?.t_ms ?? 0;
    alSegmento({ cuadros: finales.map((c) => ({ ...c, t_ms: Math.max(0, c.t_ms - base) })) });
  }

  function excedeLimite(cuadro: Cuadro): boolean {
    return cuadros.length >= maxCuadros || cuadro.t_ms - (cuadros[0]?.t_ms ?? cuadro.t_ms) >= maxDuracionMs;
  }

  function procesarBoton(cuadro: Cuadro): void {
    if (!abierto) return;
    if (cuadros.length > 0 && excedeLimite(cuadro)) {
      cerrar(false);
      return;
    }
    cuadros.push(cuadro);
  }

  function procesarPausa(cuadro: Cuadro): void {
    const manos = tieneManos(cuadro);
    if (esperandoSinManos) {
      if (!manos) esperandoSinManos = false;
      return;
    }
    if (!abierto) {
      if (!manos) return;
      abierto = true;
      cuadros = [cuadro];
      ultimoConManosMs = cuadro.t_ms;
      return;
    }
    if (manos) ultimoConManosMs = cuadro.t_ms;
    if (excedeLimite(cuadro)) {
      cerrar(true);
      esperandoSinManos = manos;
      return;
    }
    cuadros.push(cuadro);
    if (!manos && cuadro.t_ms - ultimoConManosMs >= pausaMs) cerrar(true);
  }

  return {
    iniciar() {
      if (modo !== "boton") return;
      vaciar();
      abierto = true;
    },
    terminar() {
      if (modo !== "boton" || !abierto) return;
      cerrar(false);
    },
    procesar(cuadro) {
      if (modo === "boton") procesarBoton(cuadro);
      else procesarPausa(cuadro);
    },
    cambiarModo(nuevo) {
      if (nuevo === modo) return;
      modo = nuevo;
      vaciar();
      esperandoSinManos = false;
    },
    reiniciar() {
      vaciar();
      esperandoSinManos = false;
    },
    get grabando() {
      return abierto;
    },
    get modo() {
      return modo;
    },
  };
}
