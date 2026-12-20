// Tarea 15 · spec frontend-app · pruebas de la lógica del playground.
import { describe, expect, it } from "vitest";
import { ErrorApi } from "../api/client";
import { accionDeInterfaz, esNoDisponible, tipoPermitido } from "./playground";

describe("lib/playground", () => {
  it("reconoce el 404 de ruta y la falta de conexión como «no disponible»", () => {
    expect(esNoDisponible(new ErrorApi("error_http", "x", 404))).toBe(true);
    expect(esNoDisponible(new ErrorApi("sin_conexion", "x"))).toBe(true);
    expect(esNoDisponible(new ErrorApi("gesto_no_encontrado", "x", 404))).toBe(false);
  });
  it("en web solo permite navegador y texto; en app de escritorio permite los 5 tipos", () => {
    expect(["aplicacion", "navegador", "teclado", "texto", "comando"].filter((t) => tipoPermitido(t))).toEqual(["navegador", "texto"]);
    expect(["aplicacion", "navegador", "teclado", "texto", "comando"].filter((t) => tipoPermitido(t, true))).toEqual([
      "aplicacion",
      "navegador",
      "teclado",
      "texto",
      "comando",
    ]);
  });
  it("mapea a la lista blanca y rechaza URL que no son https", () => {
    expect(accionDeInterfaz("texto", { texto: " Hola ", urls: [] })).toEqual({ tipo: "texto", texto: "Hola", modo: "pantalla_grande" });
    expect(accionDeInterfaz("navegador", { texto: "", urls: ["https://a.co"] })).toEqual({ tipo: "url", url: "https://a.co" });
    expect(accionDeInterfaz("navegador", { texto: "", urls: ["https://a.co", "https://b.co"] })?.tipo).toBe("pipeline");
    expect(accionDeInterfaz("navegador", { texto: "", urls: ["http://a.co"] })).toBeNull();
    expect(accionDeInterfaz("comando", { texto: "x", urls: [] })).toBeNull();
  });
});
