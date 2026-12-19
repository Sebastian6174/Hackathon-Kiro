// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Pruebas del mapeo de MediaPipe a los nombres del contrato (sin cargar el modelo).
import type { HandLandmarkerResult, HolisticLandmarkerResult, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import { describe, expect, it } from "vitest";
import { aPuntos, cuadroDeHolistic, cuadroDeManoYPose } from "./holistic";

const lista = (n: number, x: number) => Array.from({ length: n }, () => ({ x, y: 0.2, z: -0.1, visibility: 0.9 }));

describe("camera/holistic", () => {
  it("aPuntos acepta solo el número esperado y recorta la visibilidad a 0..1", () => {
    expect(aPuntos(undefined, 21)).toBeNull();
    expect(aPuntos(lista(20, 0), 21)).toBeNull();
    const puntos = aPuntos([{ x: 0.1, y: 0.2, z: 0.3, visibility: 1.4 }], 1);
    expect(puntos).toEqual([{ x: 0.1, y: 0.2, z: 0.3, visibilidad: 1 }]);
    expect(aPuntos([{ x: 0, y: 0, z: 0 }], 1)).toEqual([{ x: 0, y: 0, z: 0 }]);
  });

  it("cuadroDeHolistic conserva izquierda y derecha y no espeja x", () => {
    const r = {
      poseLandmarks: [lista(33, 0.5)],
      leftHandLandmarks: [lista(21, 0.8)],
      rightHandLandmarks: [],
    } as unknown as HolisticLandmarkerResult;
    const c = cuadroDeHolistic(r, 1234.6);
    expect(c.t_ms).toBe(1235);
    expect(c.pose).toHaveLength(33);
    expect(c.mano_izquierda?.[0]?.x).toBe(0.8);
    expect(c.mano_derecha).toBeNull();
  });

  it("cuadroDeManoYPose invierte la etiqueta porque el video no va en espejo", () => {
    const manos = {
      landmarks: [lista(21, 0.1), lista(21, 0.9)],
      handedness: [[{ categoryName: "Left" }], [{ categoryName: "Right" }]],
    } as unknown as HandLandmarkerResult;
    const pose = { landmarks: [] } as unknown as PoseLandmarkerResult;
    const c = cuadroDeManoYPose(manos, pose, 10);
    expect(c.mano_derecha?.[0]?.x).toBe(0.1);
    expect(c.mano_izquierda?.[0]?.x).toBe(0.9);
    expect(c.pose).toBeNull();
  });
});
