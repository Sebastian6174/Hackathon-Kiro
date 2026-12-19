// Persona 1 · Frontend · spec frontend-app
// Tarea 3.1. Pruebas de la traducción de errores de cámara a mensajes en español.
import { describe, expect, it } from "vitest";
import { interpretarError } from "./useCamera";

describe("interpretarError", () => {
  it("marca como negada cuando el usuario rechaza el permiso", () => {
    const r = interpretarError(new DOMException("denied", "NotAllowedError"));
    expect(r.estado).toBe("negada");
    expect(r.mensaje).toContain("permiso");
  });

  it("detecta que no hay cámara conectada", () => {
    expect(interpretarError(new DOMException("none", "NotFoundError")).estado).toBe("sin-camara");
  });

  it("avisa cuando otra aplicación usa la cámara", () => {
    const r = interpretarError(new DOMException("busy", "NotReadableError"));
    expect(r.estado).toBe("error");
    expect(r.mensaje).toContain("otra aplicación");
  });

  it("devuelve un error genérico para cualquier otra cosa", () => {
    expect(interpretarError(new Error("raro")).mensaje).toBe("No se pudo abrir la cámara.");
  });
});
