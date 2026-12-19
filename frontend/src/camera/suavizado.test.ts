import { describe, expect, it } from "vitest";
import { avanzarGrupo, crearEstadoGrupo, SUAVIZADO_MANO } from "./suavizado";

describe("camera/suavizado", () => {
  it("al aparecer por primera vez se coloca directo en el objetivo sin arrastrarse desde (0, 0)", () => {
    const estado = crearEstadoGrupo();
    avanzarGrupo(estado, [{ x: 0.6, y: 0.4 }], 100, 1 / 60, SUAVIZADO_MANO);
    expect(estado.puntos).toEqual([{ x: 0.6, y: 0.4 }]);
    expect(estado.opacidad).toBeGreaterThan(0);
  });

  it("suaviza temblor pequeño y responde más rápido ante movimientos amplios", () => {
    const lento = crearEstadoGrupo();
    avanzarGrupo(lento, [{ x: 0.5, y: 0.5 }], 0, 1 / 60, SUAVIZADO_MANO);
    avanzarGrupo(lento, [{ x: 0.502, y: 0.5 }], 16, 1 / 60, SUAVIZADO_MANO);
    const fraccionLenta = (lento.puntos![0]!.x - 0.5) / 0.002;

    const rapido = crearEstadoGrupo();
    avanzarGrupo(rapido, [{ x: 0.5, y: 0.5 }], 0, 1 / 60, SUAVIZADO_MANO);
    avanzarGrupo(rapido, [{ x: 0.65, y: 0.5 }], 16, 1 / 60, SUAVIZADO_MANO);
    const fraccionRapida = (rapido.puntos![0]!.x - 0.5) / 0.15;

    expect(fraccionLenta).toBeGreaterThan(0);
    expect(fraccionLenta).toBeLessThan(0.5);
    expect(fraccionRapida).toBeGreaterThan(fraccionLenta);
  });

  it("reposiciona al instante ante un salto mayor al umbral de reinicio", () => {
    const estado = crearEstadoGrupo();
    avanzarGrupo(estado, [{ x: 0.1, y: 0.1 }], 0, 1 / 60, SUAVIZADO_MANO);
    avanzarGrupo(estado, [{ x: 0.8, y: 0.8 }], 16, 1 / 60, SUAVIZADO_MANO);
    expect(estado.puntos).toEqual([{ x: 0.8, y: 0.8 }]);
  });

  it("mantiene los puntos durante el margen de gracia y luego los desvanece suavemente", () => {
    const estado = crearEstadoGrupo();
    avanzarGrupo(estado, [{ x: 0.5, y: 0.5 }], 100, 0.1, SUAVIZADO_MANO);
    estado.opacidad = 1;

    // Dentro de graciaMs: sigue visible sin parpadear.
    avanzarGrupo(estado, null, 150, 1 / 60, SUAVIZADO_MANO);
    expect(estado.opacidad).toBe(1);
    expect(estado.puntos).not.toBeNull();

    // Pasado el margen de gracia: comienza a bajar la opacidad hasta desaparecer.
    avanzarGrupo(estado, null, 260, 0.05, SUAVIZADO_MANO);
    expect(estado.opacidad).toBeLessThan(1);
    expect(estado.opacidad).toBeGreaterThan(0);

    for (let t = 310; t <= 500; t += 50) {
      avanzarGrupo(estado, null, t, 0.05, SUAVIZADO_MANO);
    }
    expect(estado.opacidad).toBe(0);
    expect(estado.puntos).toBeNull();
  });
});
