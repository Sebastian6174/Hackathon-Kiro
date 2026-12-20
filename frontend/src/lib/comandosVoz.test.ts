import { describe, expect, it } from "vitest";
import { coincideComandoVoz, normalizarFraseVoz, type ComandoVoz } from "./comandosVoz";

const COMANDOS: ComandoVoz[] = [
  { id: "voz-1", nombre: "Trabajo", frase: "modo trabajo", audioDataUrl: null, creado: "2026-01-01T00:00:00Z" },
  { id: "voz-2", nombre: "Música", frase: "pausar música ahora", audioDataUrl: null, creado: "2026-01-01T00:00:00Z" },
  { id: "voz-3", nombre: "Pausa", frase: "pausar", audioDataUrl: null, creado: "2026-01-01T00:00:00Z" },
];

describe("lib/comandosVoz", () => {
  it("normaliza tildes, mayúsculas y signos de puntuación", () => {
    expect(normalizarFraseVoz("  ¡Pausar Música, ahora! ")).toBe("pausar musica ahora");
  });

  it("encuentra coincidencias exactas o contenidas priorizando la frase más específica", () => {
    expect(coincideComandoVoz("activar modo trabajo por favor", COMANDOS)?.id).toBe("voz-1");
    expect(coincideComandoVoz("Pausar música ahora", COMANDOS)?.id).toBe("voz-2");
    expect(coincideComandoVoz("pausar video", COMANDOS)?.id).toBe("voz-3");
    expect(coincideComandoVoz("Trabajo", COMANDOS)?.id).toBe("voz-1");
    expect(coincideComandoVoz("abrir calculadora", COMANDOS)).toBeNull();
    // Evita falsos positivos por subcadenas parciales dentro de otras palabras o fragmentos incompletos.
    expect(coincideComandoVoz("modo", COMANDOS)).toBeNull();
    expect(coincideComandoVoz("retrabajado", COMANDOS)).toBeNull();
  });
});
