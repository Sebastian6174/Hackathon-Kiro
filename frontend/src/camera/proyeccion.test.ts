// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Pruebas de la proyección de puntos al canvas.
import { describe, expect, it } from "vitest";
import { proyectar } from "./proyeccion";

describe("camera/proyeccion", () => {
  it("con la misma proporción solo escala", () => {
    expect(proyectar({ x: 0.5, y: 0.25 }, 1280, 720, 640, 360)).toEqual({ x: 320, y: 90 });
  });

  it("recorta a los lados cuando el video es más ancho que el panel", () => {
    // Video 200x100 en panel 100x100: escala 1, se pierden 50 px a cada lado.
    expect(proyectar({ x: 0.5, y: 0.5 }, 200, 100, 100, 100)).toEqual({ x: 50, y: 50 });
    expect(proyectar({ x: 0.25, y: 0 }, 200, 100, 100, 100)).toEqual({ x: 0, y: 0 });
  });

  it("sin tamaño de video usa todo el canvas", () => {
    expect(proyectar({ x: 0.5, y: 0.5 }, 0, 0, 200, 100)).toEqual({ x: 100, y: 50 });
  });
});
