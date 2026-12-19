// Suavizado temporal adaptativo para los puntos clave del overlay de cámara.
// Reduce el temblor cuando la mano está quieta y acelera la respuesta cuando se mueve rápido,
// además de evitar parpadeos si MediaPipe pierde un fotograma aislado.
import type { Cuadro } from "../api/types";

export interface Punto2D {
  x: number;
  y: number;
}

export interface ConfigSuavizado {
  /** Velocidad exponencial mínima (1/s) para movimientos muy pequeños o en reposo. */
  velocidadBase: number;
  /** Incremento de velocidad proporcional al desplazamiento normalizado (0..1). */
  gananciaVelocidad: number;
  /** Tope de velocidad exponencial (1/s) para movimientos rápidos. */
  velocidadMaxima: number;
  /** Si un punto salta más que esta distancia normalizada, se reposiciona al instante. */
  saltoReinicio: number;
  /** Tiempo (ms) que se mantienen los puntos antes de empezar a desvanecerse si faltan en un cuadro. */
  graciaMs: number;
  /** Duración (ms) del desvanecimiento cuando el grupo desaparece. */
  desvanecerMs: number;
  /** Duración (ms) de aparición suave al detectarse el grupo. */
  aparecerMs: number;
}

export const SUAVIZADO_MANO: ConfigSuavizado = {
  velocidadBase: 16,
  gananciaVelocidad: 280,
  velocidadMaxima: 52,
  saltoReinicio: 0.35,
  graciaMs: 110,
  desvanecerMs: 130,
  aparecerMs: 75,
};

export const SUAVIZADO_POSE: ConfigSuavizado = {
  velocidadBase: 10,
  gananciaVelocidad: 140,
  velocidadMaxima: 30,
  saltoReinicio: 0.35,
  graciaMs: 150,
  desvanecerMs: 180,
  aparecerMs: 100,
};

export interface EstadoGrupo {
  puntos: Punto2D[] | null;
  opacidad: number;
  ultimoAvistamientoMs: number;
}

export function crearEstadoGrupo(): EstadoGrupo {
  return { puntos: null, opacidad: 0, ultimoAvistamientoMs: -Infinity };
}

/** Avanza un paso de interpolación y opacidad para un grupo de puntos (pose o mano). */
export function avanzarGrupo(
  estado: EstadoGrupo,
  objetivo: readonly Punto2D[] | null,
  ahoraMs: number,
  dtSeg: number,
  config: ConfigSuavizado,
): EstadoGrupo {
  const dt = Math.max(0, Math.min(dtSeg, 0.05));

  if (objetivo && objetivo.length > 0) {
    estado.ultimoAvistamientoMs = ahoraMs;
    const apareciendo = !estado.puntos || estado.opacidad <= 0.01 || estado.puntos.length !== objetivo.length;

    if (apareciendo) {
      estado.puntos = objetivo.map((p) => ({ x: p.x, y: p.y }));
    } else if (estado.puntos) {
      for (let i = 0; i < objetivo.length; i += 1) {
        const cur = estado.puntos[i]!;
        const meta = objetivo[i]!;
        const dx = meta.x - cur.x;
        const dy = meta.y - cur.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= config.saltoReinicio) {
          cur.x = meta.x;
          cur.y = meta.y;
        } else if (dist > 0) {
          const velocidad = Math.min(config.velocidadMaxima, config.velocidadBase + dist * config.gananciaVelocidad);
          const factor = 1 - Math.exp(-velocidad * dt);
          cur.x += dx * factor;
          cur.y += dy * factor;
        }
      }
    }

    const incremento = config.aparecerMs > 0 ? (dt * 1000) / config.aparecerMs : 1;
    estado.opacidad = Math.min(1, estado.opacidad + Math.max(incremento, 0.25));
    return estado;
  }

  if (!estado.puntos) {
    estado.opacidad = 0;
    return estado;
  }

  if (ahoraMs - estado.ultimoAvistamientoMs <= config.graciaMs) {
    return estado;
  }

  const decaimiento = config.desvanecerMs > 0 ? (dt * 1000) / config.desvanecerMs : 1;
  estado.opacidad = Math.max(0, estado.opacidad - decaimiento);
  if (estado.opacidad === 0) {
    estado.puntos = null;
  }
  return estado;
}

export interface EstadoSuavizado {
  pose: EstadoGrupo;
  manoIzquierda: EstadoGrupo;
  manoDerecha: EstadoGrupo;
  hayContenido: boolean;
}

export interface SuavizadorCuadro {
  actualizar: (cuadro: Cuadro | null, ahoraMs: number, dtSeg: number) => EstadoSuavizado;
  reiniciar: () => void;
}

export function crearSuavizador(): SuavizadorCuadro {
  const pose = crearEstadoGrupo();
  const manoIzquierda = crearEstadoGrupo();
  const manoDerecha = crearEstadoGrupo();

  return {
    actualizar(cuadro, ahoraMs, dtSeg) {
      avanzarGrupo(pose, cuadro?.pose ?? null, ahoraMs, dtSeg, SUAVIZADO_POSE);
      avanzarGrupo(manoIzquierda, cuadro?.mano_izquierda ?? null, ahoraMs, dtSeg, SUAVIZADO_MANO);
      avanzarGrupo(manoDerecha, cuadro?.mano_derecha ?? null, ahoraMs, dtSeg, SUAVIZADO_MANO);
      const hayContenido = pose.opacidad > 0 || manoIzquierda.opacidad > 0 || manoDerecha.opacidad > 0;
      return { pose, manoIzquierda, manoDerecha, hayContenido };
    },
    reiniciar() {
      pose.puntos = null;
      pose.opacidad = 0;
      pose.ultimoAvistamientoMs = -Infinity;
      manoIzquierda.puntos = null;
      manoIzquierda.opacidad = 0;
      manoIzquierda.ultimoAvistamientoMs = -Infinity;
      manoDerecha.puntos = null;
      manoDerecha.opacidad = 0;
      manoDerecha.ultimoAvistamientoMs = -Infinity;
    },
  };
}
