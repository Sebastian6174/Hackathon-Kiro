// Tarea 15 · spec frontend-app · pruebas de la conversión de flujos a pipeline.
import { describe, expect, it } from "vitest";
import { armarPipeline, esDisponible, pasoDeEntrada } from "./accionFlujo";

describe("accionFlujo", () => {
  it("convierte enlace, texto y voz a pasos de la lista blanca", () => {
    expect(pasoDeEntrada("enlace", "https://ejemplo.com")).toEqual({ tipo: "url", url: "https://ejemplo.com" });
    expect(pasoDeEntrada("texto", "«Hola»")).toEqual({ tipo: "texto", texto: "Hola", modo: "pantalla_grande" });
    expect(pasoDeEntrada("hablar", "Listo")).toEqual({ tipo: "texto", texto: "Listo", modo: "voz" });
  });

  it("rechaza tipos fuera de la lista blanca y URLs que no son https", () => {
    expect(esDisponible("terminal")).toBe(false);
    expect(pasoDeEntrada("terminal", "echo hola")).toBeNull();
    expect(pasoDeEntrada("abrir-url", "http://ejemplo.com")).toBeNull();
  });

  it("arma el pipeline y cuenta los omitidos; sin pasos válidos no hay acción", () => {
    const r = armarPipeline([
      { clave: "texto", valor: "Hola" },
      { clave: "esperar", valor: "wait 1000ms" },
    ]);
    expect(r.accion?.pasos).toHaveLength(1);
    expect(r.omitidos).toBe(1);
    expect(armarPipeline([{ clave: "comando", valor: "x" }]).accion).toBeNull();
  });

  it("limita a 5 pasos", () => {
    const entradas = Array.from({ length: 7 }, () => ({ clave: "texto", valor: "a" }));
    const r = armarPipeline(entradas);
    expect(r.accion?.pasos).toHaveLength(5);
    expect(r.omitidos).toBe(2);
  });
});
