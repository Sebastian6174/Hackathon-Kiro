// Tarea 5 · spec frontend-app · pruebas de filtros y conteos de la Biblioteca.
import { describe, expect, it } from "vitest";
import { MOSAICOS_INICIALES, SENAS_OCULTAS } from "../data/mock";
import { filtrarMosaicos, resumenBiblioteca, textoResumen } from "./biblioteca";

describe("filtrarMosaicos", () => {
  it("muestra todo en la pestaña Todas", () => {
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "todas", "")).toHaveLength(8);
  });

  it("separa validadas, pendientes y atajos", () => {
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "validadas", "").map((m) => m.glosa)).toEqual([
      "DOLOR",
      "CABEZA",
      "CITA",
      "GRACIAS",
    ]);
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "pendientes", "").map((m) => m.glosa)).toEqual(["MEDICINA", "AYUDA"]);
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "atajos", "").map((m) => m.glosa)).toEqual(["PALMA ARRIBA", "PUÑO GIRO"]);
  });

  it("busca por glosa o significado sin importar tildes", () => {
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "todas", "puno").map((m) => m.id)).toEqual(["puno-giro"]);
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "todas", "turno").map((m) => m.id)).toEqual(["cita"]);
  });

  it("combina pestaña y búsqueda", () => {
    expect(filtrarMosaicos(MOSAICOS_INICIALES, "pendientes", "dolor")).toEqual([]);
  });
});

describe("resumenBiblioteca", () => {
  it("reproduce el resumen del diseño: 20 · 14 · 6", () => {
    const r = resumenBiblioteca(MOSAICOS_INICIALES, SENAS_OCULTAS);
    expect(textoResumen(r)).toBe("20 señas · 14 validadas · 6 pendientes");
  });

  it("no cuenta los atajos como señas", () => {
    const soloAtajos = MOSAICOS_INICIALES.filter((m) => m.tipo === "atajo");
    expect(resumenBiblioteca(soloAtajos, { validadas: 0, pendientes: 0 }).total).toBe(0);
  });
});
