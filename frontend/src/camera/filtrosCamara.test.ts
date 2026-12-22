import { describe, expect, it } from "vitest";
import {
  construirCssFilter,
  esFiltroCamaraActivo,
  FILTROS_CAMARA_DEFECTO,
  filtrosDesdePreset,
} from "./filtrosCamara";

describe("camera/filtrosCamara", () => {
  it("devuelve none en el preset Natural y cadena CSS válida en Poca luz", () => {
    expect(esFiltroCamaraActivo(FILTROS_CAMARA_DEFECTO)).toBe(false);
    expect(construirCssFilter(FILTROS_CAMARA_DEFECTO)).toBe("none");

    const pocaLuz = filtrosDesdePreset("poca_luz");
    expect(esFiltroCamaraActivo(pocaLuz)).toBe(true);
    expect(construirCssFilter(pocaLuz)).toBe("brightness(1.32) contrast(1.18) saturate(1.10)");
  });
});
