// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Pruebas del segmentador: corte por pausa, corte por botón, descarte de cortos y límite.
import { describe, expect, it } from "vitest";
import type { Cuadro, Punto, Secuencia } from "../api/types";
import { crearSegmentador, MIN_CUADROS_CON_MANOS, type MotivoDescarte, type OpcionesSegmentador } from "./segmenter";

const MANO: Punto[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
const DT = 33;

function cuadro(t_ms: number, conManos: boolean): Cuadro {
  return { t_ms, pose: null, mano_izquierda: conManos ? MANO : null, mano_derecha: null };
}

/** Alimenta `n` cuadros consecutivos desde `desde` ms y devuelve el tiempo del siguiente cuadro. */
function alimentar(s: { procesar: (c: Cuadro) => void }, desde: number, n: number, conManos: boolean): number {
  let t = desde;
  for (let i = 0; i < n; i += 1) {
    s.procesar(cuadro(t, conManos));
    t += DT;
  }
  return t;
}

/** Primer segmento entregado; falla la prueba si no hubo ninguno. */
function primero(segmentos: Secuencia[]): Secuencia {
  const s = segmentos[0];
  if (!s) throw new Error("No se entregó ningún segmento");
  return s;
}

function montar(opciones: OpcionesSegmentador) {
  const segmentos: Secuencia[] = [];
  const descartes: MotivoDescarte[] = [];
  const s = crearSegmentador(opciones, (x) => segmentos.push(x), (m) => descartes.push(m));
  return { s, segmentos, descartes };
}

describe("camera/segmenter", () => {
  it("corta el segmento tras 600 ms sin manos", () => {
    const { s, segmentos } = montar({ modo: "pausa" });
    let t = alimentar(s, 1000, 15, true);
    t = alimentar(s, t, 10, false); // 330 ms: todavía abierto
    expect(segmentos).toHaveLength(0);
    expect(s.grabando).toBe(true);
    alimentar(s, t, 10, false); // supera 600 ms
    expect(segmentos).toHaveLength(1);
    expect(s.grabando).toBe(false);
    const { cuadros } = primero(segmentos);
    expect(cuadros).toHaveLength(15); // sin los cuadros vacíos del final
    expect(cuadros[0]?.t_ms).toBe(0);
  });

  it("no abre segmento mientras no haya manos y no corta si las manos vuelven antes de 600 ms", () => {
    const { s, segmentos } = montar({ modo: "pausa" });
    let t = alimentar(s, 0, 20, false);
    expect(s.grabando).toBe(false);
    t = alimentar(s, t, 10, true);
    t = alimentar(s, t, 10, false); // 330 ms
    t = alimentar(s, t, 10, true);
    expect(segmentos).toHaveLength(0);
    expect(s.grabando).toBe(true);
    alimentar(s, t, 20, false);
    expect(segmentos).toHaveLength(1);
    expect(primero(segmentos).cuadros.length).toBe(30);
  });

  it("corta el segmento al pulsar el botón", () => {
    const { s, segmentos } = montar({ modo: "boton" });
    alimentar(s, 0, 5, true); // antes de iniciar no se acumula
    s.iniciar();
    expect(s.grabando).toBe(true);
    let t = alimentar(s, 500, 12, true);
    t = alimentar(s, t, 20, false); // en modo botón la pausa no corta
    expect(segmentos).toHaveLength(0);
    expect(t).toBeGreaterThan(0);
    s.terminar();
    expect(segmentos).toHaveLength(1);
    expect(primero(segmentos).cuadros).toHaveLength(32);
    expect(primero(segmentos).cuadros[0]?.t_ms).toBe(0);
    expect(s.grabando).toBe(false);
  });

  it("descarta segmentos con menos de 8 cuadros con manos", () => {
    expect(MIN_CUADROS_CON_MANOS).toBe(8);
    const boton = montar({ modo: "boton" });
    boton.s.iniciar();
    alimentar(boton.s, 0, MIN_CUADROS_CON_MANOS - 1, true);
    alimentar(boton.s, 300, 30, false); // cuadros sin manos no cuentan
    boton.s.terminar();
    expect(boton.segmentos).toHaveLength(0);
    expect(boton.descartes).toEqual(["corto"]);

    const pausa = montar({ modo: "pausa" });
    const t = alimentar(pausa.s, 0, MIN_CUADROS_CON_MANOS - 1, true);
    alimentar(pausa.s, t, 30, false);
    expect(pausa.segmentos).toHaveLength(0);
    expect(pausa.descartes).toEqual(["corto"]);

    const justo = montar({ modo: "boton" });
    justo.s.iniciar();
    alimentar(justo.s, 0, MIN_CUADROS_CON_MANOS, true);
    justo.s.terminar();
    expect(justo.segmentos).toHaveLength(1);
  });

  it("cierra el segmento al llegar al límite de duración", () => {
    const { s, segmentos } = montar({ modo: "pausa", maxDuracionMs: 1000 });
    alimentar(s, 0, 60, true); // manos todo el tiempo, 1980 ms
    expect(segmentos.length).toBeGreaterThanOrEqual(1);
    // Con las manos arriba no se abre otro segmento hasta que bajen.
    expect(segmentos).toHaveLength(1);
    expect(primero(segmentos).cuadros.at(-1)?.t_ms).toBeLessThan(1000);
    expect(s.grabando).toBe(false);
  });

  it("en modo botón el límite de cuadros no pasa de 300", () => {
    const { s, segmentos } = montar({ modo: "boton", maxDuracionMs: 10 * 60 * 1000 });
    s.iniciar();
    alimentar(s, 0, 400, true);
    expect(segmentos).toHaveLength(1);
    expect(primero(segmentos).cuadros).toHaveLength(300);
  });

  it("cambiar de modo abandona el segmento en curso", () => {
    const { s, segmentos } = montar({ modo: "pausa" });
    alimentar(s, 0, 10, true);
    s.cambiarModo("boton");
    expect(s.grabando).toBe(false);
    s.terminar();
    expect(segmentos).toHaveLength(0);
  });

  it("cierra por quietud de manos dentro del cuadro sin esperar al máximo de duración", () => {
    const { s, segmentos } = montar({ modo: "pausa", pausaQuietudMs: 300, maxDuracionMs: 6000 });
    let t = 0;
    // Movimiento inicial durante 10 cuadros (~330 ms)
    for (let i = 0; i < 10; i += 1) {
      const manoMov: Punto[] = Array.from({ length: 21 }, () => ({ x: 0.3 + i * 0.03, y: 0.5, z: 0 }));
      s.procesar({ t_ms: t, pose: null, mano_izquierda: manoMov, mano_derecha: null });
      t += DT;
    }
    expect(segmentos).toHaveLength(0);
    // Manos quietas en cámara durante >300 ms
    const manoQuieta: Punto[] = Array.from({ length: 21 }, () => ({ x: 0.57, y: 0.5, z: 0 }));
    for (let i = 0; i < 15; i += 1) {
      s.procesar({ t_ms: t, pose: null, mano_izquierda: manoQuieta, mano_derecha: null });
      t += DT;
    }
    expect(segmentos).toHaveLength(1);
    expect(s.grabando).toBe(false);
    // Seguir con las manos quietas no dispara un segundo segmento repetido.
    for (let i = 0; i < 15; i += 1) {
      s.procesar({ t_ms: t, pose: null, mano_izquierda: manoQuieta, mano_derecha: null });
      t += DT;
    }
    expect(segmentos).toHaveLength(1);
  });

  it("compacta la salida al máximo de cuadros pedido para acelerar el envío al backend", () => {
    const { s, segmentos } = montar({ modo: "boton", maxCuadrosSalida: 32 });
    s.iniciar();
    alimentar(s, 0, 120, true);
    s.terminar();
    expect(segmentos).toHaveLength(1);
    expect(primero(segmentos).cuadros).toHaveLength(32);
  });

  it("ignora parpadeos accidentales por debajo de minCuadrosParaDescarte sin disparar error", () => {
    const { s, segmentos, descartes } = montar({ modo: "pausa", minCuadrosParaDescarte: 5 });
    const t = alimentar(s, 0, 3, true); // parpadeo de 3 cuadros al mover la mano del mouse
    alimentar(s, t, 25, false);
    expect(segmentos).toHaveLength(0);
    expect(descartes).toEqual([]);
  });
});
