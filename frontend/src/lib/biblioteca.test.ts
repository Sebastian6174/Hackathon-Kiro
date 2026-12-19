// Tarea 5 · spec frontend-app · pruebas de filtros y conteos de la Biblioteca.
import { describe, expect, it } from "vitest";
import { MOSAICOS_INICIALES, SENAS_OCULTAS } from "../data/mock";
import type { Mosaico } from "../types";
import { filtrarMosaicos, PESTANAS, resumenBiblioteca, textoResumen } from "./biblioteca";

describe("filtrarMosaicos", () => {
  it("muestra todo en la pestaña Todas", () => {
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "todas", "")).toHaveLength(8);
  });

  it("separa señas y atajos", () => {
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "senas", "").map((m) => m.glosa)).toEqual([
      "DOLOR",
      "CABEZA",
      "MEDICINA",
      "CITA",
      "GRACIAS",
      "AYUDA",
    ]);
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "atajos", "").map((m) => m.glosa)).toEqual(["PALMA ARRIBA", "PUÑO GIRO"]);
  });

  it("no tiene pestañas de validación (trabajo futuro)", () => {
    expect(PESTANAS.map((p) => p.id)).toEqual(["todas", "senas", "atajos"]);
  });

  it("busca por glosa o significado sin importar tildes", () => {
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "todas", "puno").map((m) => m.id)).toEqual(["puno-giro"]);
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "todas", "turno").map((m) => m.id)).toEqual(["cita"]);
  });

  it("combina pestaña y búsqueda", () => {
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "atajos", "dolor")).toEqual([]);
  });
});

describe("filtrarMosaicos con datos reales del backend", () => {
  const reales: Mosaico[] = [
    { id: "1", glosa: "DOLOR", subtitulo: "Cita médica", tipo: "sena", estado: "validada", validaciones: 0 },
    { id: "2", glosa: "FIEBRE", subtitulo: "Cita médica", tipo: "sena", estado: "validada", validaciones: 0 },
  ];
  it("muestra todas las señas en la pestaña Señas", () => {
    expect(filtrarMosaicos(reales, "senas", "").map((m) => m.glosa)).toEqual(["DOLOR", "FIEBRE"]);
  });
  it("el resumen sale solo de los datos, sin señas ocultas", () => {
    expect(textoResumen(resumenBiblioteca(reales))).toBe("2 señas");
    expect(textoResumen(resumenBiblioteca(reales.slice(0, 1)))).toBe("1 seña");
    expect(textoResumen(resumenBiblioteca([]))).toBe("0 señas");
  });
});

describe("resumenBiblioteca", () => {
  it("reproduce el total del diseño: 20 señas", () => {
    expect(textoResumen(resumenBiblioteca(MOSAICOS_INICIALES, SENAS_OCULTAS))).toBe("20 señas");
  });

  it("no cuenta los atajos como señas", () => {
    const soloAtajos = MOSAICOS_INICIALES.filter((m) => m.tipo === "atajo");
    expect(resumenBiblioteca(soloAtajos).total).toBe(0);
  });
});
