// Tarea 8 · spec frontend-app · pruebas del resumen de atajos.
import { describe, expect, it } from "vitest";
import { resumenAplicacion, resumenNavegador, resumenSimple } from "./atajo";

describe("resumenAplicacion", () => {
  it("reproduce los pasos del diseño", () => {
    const r = resumenAplicacion({
      gesto: "Palma arriba",
      aplicacion: "Visual Studio Code",
      argumentos: "~/proyectos/clase-ia",
      siAbierta: "Traer al frente",
    });
    expect(r.pasos).toEqual([
      "Abrir Visual Studio Code",
      "Carpeta ~/proyectos/clase-ia",
      "Si ya está abierta, traer al frente",
    ]);
  });

  it("omite la carpeta cuando no hay argumentos", () => {
    const r = resumenAplicacion({ gesto: "A", aplicacion: "Spotify", argumentos: "  ", siAbierta: "No hacer nada" });
    expect(r.pasos).toEqual(["Abrir Spotify", "Si ya está abierta, no hacer nada"]);
  });
});

describe("resumenNavegador", () => {
  it("lista una pestaña por URL con su dominio", () => {
    const r = resumenNavegador({
      gesto: "Palma arriba",
      navegador: "Chrome",
      perfil: "Univalle",
      urls: ["https://meet.google.com/abc-defg", "https://classroom.google.com/c/x", " "],
    });
    expect(r.pasos).toEqual([
      "Abrir Chrome · perfil Univalle",
      "Pestaña 1 · meet.google.com",
      "Pestaña 2 · classroom.google.com",
    ]);
    expect(r.frase).toContain("2 páginas");
  });

  it("usa singular con una sola página", () => {
    const r = resumenNavegador({ gesto: "A", navegador: "Edge", perfil: "", urls: ["https://uno.co"] });
    expect(r.frase).toContain("1 página");
    expect(r.pasos[0]).toBe("Abrir Edge");
  });
});

describe("resumenSimple", () => {
  it("avisa cuando falta el valor", () => {
    expect(resumenSimple({ gesto: "A", accion: "Escribir texto", valor: "" }).pasos[0]).toBe(
      "Escribir texto: (sin definir)",
    );
  });
});
