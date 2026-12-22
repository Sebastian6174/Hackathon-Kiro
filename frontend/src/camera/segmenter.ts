// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Segmentador puro de señas: por botón (iniciar/terminar), por pausa sin manos o por quietud de manos en cámara.
// Descarta segmentos con menos cuadros con manos que el mínimo del backend (backend/lsc/comun.py: MIN_CUADROS_CON_MANOS = 8).
import type { Cuadro, Punto, Secuencia } from "../api/types";

export type ModoSegmentacion = "boton" | "pausa";
export type MotivoDescarte = "corto";

/** Mismo valor que MIN_CUADROS_CON_MANOS en backend/lsc/comun.py. Si cambia allá, cambia aquí. */
export const MIN_CUADROS_CON_MANOS = 8;
export const PAUSA_MS = 600;
export const MAX_DURACION_MS = 6000;
/** Máximo de cuadros que acepta el contrato en una Secuencia. */
export const MAX_CUADROS = 300;
/** Umbral normalizado de movimiento por cuadro para considerar que las manos se detuvieron. */
export const UMBRAL_QUIETUD_DEFECTO = 0.014;

const PUNTOS_CONTROL_MANO = [0, 4, 8, 12, 16, 20] as const;

export interface OpcionesSegmentador {
  modo: ModoSegmentacion;
  minCuadrosConManos?: number;
  /** Mínimo de cuadros con manos para notificar `alDescartar("corto")`; por debajo se ignora como parpadeo accidental. */
  minCuadrosParaDescarte?: number;
  pausaMs?: number;
  /** Si se define, también cierra la seña cuando las manos permanecen quietas este tiempo dentro del cuadro. */
  pausaQuietudMs?: number;
  umbralQuietud?: number;
  maxDuracionMs?: number;
  maxCuadros?: number;
  /** Si se define, remuestrea uniformemente la secuencia de salida a como máximo este número de cuadros. */
  maxCuadrosSalida?: number;
}

export interface Segmentador {
  /** Modo botón: empieza a acumular cuadros. En modo pausa no hace nada. */
  iniciar: () => void;
  /** Modo botón: termina la seña y la entrega o la descarta. */
  terminar: () => void;
  /** Cierra de inmediato el segmento abierto (útil en modo pausa para reconocer sin esperar). */
  forzarCierre: () => void;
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

function desplazamientoMano(a: readonly Punto[] | null, b: readonly Punto[] | null): number {
  if (!a && !b) return 0;
  if (!a || !b) return 1; // apareció o desapareció una mano → movimiento real
  let maximo = 0;
  for (const idx of PUNTOS_CONTROL_MANO) {
    const pa = a[idx];
    const pb = b[idx];
    if (!pa || !pb) continue;
    const d = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (d > maximo) maximo = d;
  }
  return maximo;
}

function desplazamientoManos(anterior: Cuadro | null, actual: Cuadro): number {
  if (!anterior) return 1;
  return Math.max(
    desplazamientoMano(anterior.mano_izquierda, actual.mano_izquierda),
    desplazamientoMano(anterior.mano_derecha, actual.mano_derecha),
  );
}

export function compactarCuadros(cuadros: readonly Cuadro[], maximo: number): Cuadro[] {
  if (maximo <= 0 || cuadros.length <= maximo) return [...cuadros];
  const salida: Cuadro[] = [];
  const paso = (cuadros.length - 1) / (maximo - 1);
  for (let i = 0; i < maximo; i += 1) {
    salida.push(cuadros[Math.round(i * paso)]!);
  }
  return salida;
}

/** Crea el segmentador. `alSegmento` recibe cada secuencia válida; `alDescartar` los segmentos cortos. */
export function crearSegmentador(
  opciones: OpcionesSegmentador,
  alSegmento: (secuencia: Secuencia) => void,
  alDescartar?: (motivo: MotivoDescarte) => void,
): Segmentador {
  const minManos = opciones.minCuadrosConManos ?? MIN_CUADROS_CON_MANOS;
  const minParaDescarte = opciones.minCuadrosParaDescarte ?? 1;
  const pausaMs = opciones.pausaMs ?? PAUSA_MS;
  const pausaQuietudMs = opciones.pausaQuietudMs;
  const umbralQuietud = opciones.umbralQuietud ?? UMBRAL_QUIETUD_DEFECTO;
  const maxDuracionMs = opciones.maxDuracionMs ?? MAX_DURACION_MS;
  const maxCuadros = Math.min(opciones.maxCuadros ?? MAX_CUADROS, MAX_CUADROS);
  const maxCuadrosSalida = opciones.maxCuadrosSalida;

  let modo = opciones.modo;
  let abierto = false;
  let cuadros: Cuadro[] = [];
  let cuadrosConManosEnSegmento = 0;
  let ultimoConManosMs = 0;
  let ultimoMovimientoMs = 0;
  let cuadroAnterior: Cuadro | null = null;
  // Tras cortar por límite en modo pausa, se espera a que bajen las manos para no abrir otro segmento enseguida.
  let esperandoSinManos = false;
  // Tras cortar por quietud en cámara, se espera a que bajen o vuelvan a moverse las manos.
  let esperandoNuevoMovimiento = false;

  function vaciar(): void {
    abierto = false;
    cuadros = [];
    cuadrosConManosEnSegmento = 0;
  }

  function cerrar(recortarFinal: boolean): void {
    let finales = cuadros;
    vaciar();
    if (recortarFinal) {
      let fin = finales.length;
      while (fin > 0 && !tieneManos(finales[fin - 1] as Cuadro)) fin -= 1;
      finales = finales.slice(0, fin);
    }
    const manosValidas = contarCuadrosConManos(finales);
    if (manosValidas < minManos) {
      if (manosValidas >= minParaDescarte) alDescartar?.("corto");
      return;
    }
    if (maxCuadrosSalida && finales.length > maxCuadrosSalida) {
      finales = compactarCuadros(finales, maxCuadrosSalida);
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
    if (tieneManos(cuadro)) cuadrosConManosEnSegmento += 1;
  }

  function procesarPausa(cuadro: Cuadro): void {
    const manos = tieneManos(cuadro);
    const movimiento = desplazamientoManos(cuadroAnterior, cuadro);
    cuadroAnterior = cuadro;

    if (esperandoSinManos) {
      if (!manos) esperandoSinManos = false;
      return;
    }
    if (esperandoNuevoMovimiento) {
      if (!manos) {
        esperandoNuevoMovimiento = false;
        return;
      }
      if (movimiento > umbralQuietud * 1.4) {
        esperandoNuevoMovimiento = false;
      } else {
        return;
      }
    }
    if (!abierto) {
      if (!manos) return;
      abierto = true;
      cuadros = [cuadro];
      cuadrosConManosEnSegmento = 1;
      ultimoConManosMs = cuadro.t_ms;
      ultimoMovimientoMs = cuadro.t_ms;
      return;
    }
    if (manos) {
      ultimoConManosMs = cuadro.t_ms;
      cuadrosConManosEnSegmento += 1;
      if (movimiento > umbralQuietud) {
        ultimoMovimientoMs = cuadro.t_ms;
      }
    }
    if (excedeLimite(cuadro)) {
      cerrar(true);
      esperandoSinManos = manos;
      return;
    }
    cuadros.push(cuadro);
    if (!manos && cuadro.t_ms - ultimoConManosMs >= pausaMs) {
      cerrar(true);
      return;
    }
    if (
      pausaQuietudMs !== undefined &&
      manos &&
      cuadrosConManosEnSegmento >= minManos &&
      cuadro.t_ms - ultimoMovimientoMs >= pausaQuietudMs
    ) {
      cerrar(true);
      esperandoNuevoMovimiento = true;
    }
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
    forzarCierre() {
      if (!abierto) return;
      cerrar(modo === "pausa");
      if (modo === "pausa") esperandoNuevoMovimiento = true;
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
      esperandoNuevoMovimiento = false;
      cuadroAnterior = null;
    },
    reiniciar() {
      vaciar();
      esperandoSinManos = false;
      esperandoNuevoMovimiento = false;
      cuadroAnterior = null;
    },
    get grabando() {
      return abierto;
    },
    get modo() {
      return modo;
    },
  };
}
