import { describe, expect, it } from "vitest";
import { dividirLineasSubtitulo } from "./camaraVirtual";

describe("lib/camaraVirtual", () => {
  it("divide frases en líneas limpias para subtítulos de videollamada", () => {
    expect(dividirLineasSubtitulo("")).toEqual([]);
    expect(dividirLineasSubtitulo("Hola, buenos días")).toEqual(["Hola, buenos días"]);
    const lineas = dividirLineasSubtitulo(
      "Hola a todos en la reunión, hoy vamos a presentar el avance del proyecto Señas Vivas",
      36,
    );
    expect(lineas.length).toBe(2);
    expect(lineas[0]!.length).toBeLessThanOrEqual(36);
    expect(lineas[1]!.endsWith("…")).toBe(true);
  });
});
