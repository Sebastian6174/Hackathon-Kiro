// Tarea 15 · spec frontend-app · /voz primero y speechSynthesis como respaldo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detenerVoz, estaHablandoSistema, hablar, reiniciarVozServidor } from "./speak";

class Utterance {
  lang = "";
  voice: unknown = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public text: string) {}
}

function respuestaError(estado: number): Response {
  return new Response(JSON.stringify({ codigo: "voz_no_disponible", mensaje: "La voz no está disponible" }), {
    status: estado,
    headers: { "Content-Type": "application/json" },
  });
}

describe("hablar", () => {
  const dicho: string[] = [];
  const llamadas: string[] = [];

  beforeEach(() => {
    dicho.length = 0;
    llamadas.length = 0;
    reiniciarVozServidor();
    vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
    vi.stubGlobal("window", {
      speechSynthesis: {
        cancel: () => undefined,
        getVoices: () => [],
        speak: (u: Utterance) => dicho.push(u.text),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("llama primero a /voz y usa la voz del navegador cuando responde 503", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      llamadas.push(String(url));
      return respuestaError(503);
    });
    const origen = await hablar("Me duele la cabeza");
    expect(llamadas[0]).toMatch(/\/voz$/);
    expect(origen).toBe("navegador");
    expect(dicho).toEqual(["Me duele la cabeza"]);
  });

  it("usa la voz del navegador si el servidor no responde", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await hablar("Hola")).toBe("navegador");
  });

  it("no habla ni llama al servidor con un texto vacío", async () => {
    vi.stubGlobal("fetch", async () => {
      llamadas.push("llamada");
      return respuestaError(503);
    });
    const alTerminar = vi.fn();
    expect(await hablar("   ", alTerminar)).toBe("ninguna");
    expect(llamadas).toEqual([]);
    expect(alTerminar).toHaveBeenCalledOnce();
  });

  it("activa protección anti-eco mientras el sistema habla", async () => {
    vi.stubGlobal("fetch", async () => respuestaError(503));
    expect(estaHablandoSistema()).toBe(false);
    await hablar("Aviso enviado al celular");
    expect(estaHablandoSistema()).toBe(true);
    detenerVoz();
    // Mantiene la ventana anti-eco posterior tras terminar de hablar.
    expect(estaHablandoSistema()).toBe(true);
  });
});
