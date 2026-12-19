// Tarea 5 · spec frontend-app · pruebas de utilidades de texto.
import { describe, expect, it } from "vitest";
import { dominioDe, formatearDecimal, formatearPorcentaje, minusculaInicial, normalizar, textoUsos } from "./texto";

describe("texto", () => {
  it("normaliza tildes y mayúsculas", () => {
    expect(normalizar("  PUÑO Giro ")).toBe("puno giro");
    expect(normalizar("Señas")).toBe("senas");
  });

  it("usa coma decimal", () => {
    expect(formatearDecimal(0.94)).toBe("0,94");
    expect(formatearDecimal(0.8)).toBe("0,80");
  });

  it("formatea porcentajes con espacio", () => {
    expect(formatearPorcentaje(0.914)).toBe("91 %");
  });

  it("concuerda el singular y el plural de usos", () => {
    expect(textoUsos(1)).toBe("1 uso");
    expect(textoUsos(42)).toBe("42 usos");
  });

  it("baja la primera letra", () => {
    expect(minusculaInicial("Traer al frente")).toBe("traer al frente");
  });

  it("extrae el dominio y tolera URLs inválidas", () => {
    expect(dominioDe("https://meet.google.com/abc-defg")).toBe("meet.google.com");
    expect(dominioDe("no es url")).toBe("no es url");
  });
});
