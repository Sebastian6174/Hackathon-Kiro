import { afterEach, describe, expect, it, vi } from "vitest";
import { listarSenas, subprotocolosWebSocketSesion } from "./client";
import {
  CONFIG_AGENTE_DEFECTO,
  extraerClavesHeredadasAgente,
  guardarConfigAgente,
} from "../lib/agenteConfig";
import {
  _reiniciarCacheTokenSesionParaPruebas,
  obtenerTokenSesionEscritorio,
  obtenerTokenSesionSincrono,
} from "../lib/escritorio";
import {
  CONFIG_STT_DEFECTO,
  extraerClavesHeredadasStt,
  guardarConfigStt,
} from "../lib/sttConfig";

describe("Seguridad Fase 1 — token de sesión en cliente HTTP y WebSocket", () => {
  afterEach(() => {
    _reiniciarCacheTokenSesionParaPruebas();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("construye subprotocolos WebSocket solo cuando hay token sin exponerlo en la URL", () => {
    expect(subprotocolosWebSocketSesion("")).toBeUndefined();
    expect(subprotocolosWebSocketSesion("   ")).toBeUndefined();
    expect(subprotocolosWebSocketSesion("tok-seguro-123")).toEqual([
      "iris-v1",
      "iris-auth.tok-seguro-123",
    ]);
  });

  it("obtiene el token desde Tauri en memoria, nunca lo guarda en localStorage y lo envía en X-Iris-Token", async () => {
    const invokeMock = vi.fn().mockResolvedValue("token-sesion-xyz-999");
    const setItemMock = vi.fn();
    vi.stubGlobal("window", {
      location: { hostname: "localhost", protocol: "http:" },
      localStorage: {
        getItem: vi.fn().mockReturnValue(null),
        setItem: setItemMock,
        clear: vi.fn(),
        length: 0,
      },
      __TAURI_INTERNALS__: { invoke: invokeMock },
    });

    const token = await obtenerTokenSesionEscritorio();
    expect(token).toBe("token-sesion-xyz-999");
    expect(obtenerTokenSesionSincrono()).toBe("token-sesion-xyz-999");
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("obtener_token_sesion");

    // Verifica que el token jamás se persista en localStorage
    expect(setItemMock).not.toHaveBeenCalled();

    // Verifica que las llamadas HTTP incluyan X-Iris-Token
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await listarSenas();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    expect(headers["X-Iris-Token"]).toBe("token-sesion-xyz-999");
  });

  it("nunca guarda API keys de modelos ni STT en texto plano en localStorage (Fase 2)", () => {
    const almacen = new Map<string, string>();
    vi.stubGlobal("window", {
      dispatchEvent: vi.fn(),
      localStorage: {
        getItem: (k: string) => almacen.get(k) ?? null,
        setItem: (k: string, v: string) => almacen.set(k, v),
        clear: () => almacen.clear(),
      },
    });

    guardarConfigAgente({
      ...CONFIG_AGENTE_DEFECTO,
      apiKeys: { gemini: "AIza-secreto-no-debe-guardarse", openai: "sk-proj-tampoco" },
    });
    const crudoAgente = almacen.get("senas-vivas.agente-skydive.v1") ?? "";
    expect(crudoAgente).not.toContain("AIza-secreto-no-debe-guardarse");
    expect(crudoAgente).not.toContain("sk-proj-tampoco");

    guardarConfigStt({
      ...CONFIG_STT_DEFECTO,
      proveedor: "groq",
      apiKeys: { groq: "gsk_secreto_no_guardar" },
    });
    const crudoStt = almacen.get("senas-vivas.stt-config.v1") ?? "";
    expect(crudoStt).not.toContain("gsk_secreto_no_guardar");
    expect(crudoStt).toContain('"proveedor":"groq"');

    // Simula migración de claves heredadas de una versión anterior
    almacen.set(
      "senas-vivas.agente-skydive.v1",
      JSON.stringify({ ...CONFIG_AGENTE_DEFECTO, apiKeys: { gemini: "AIza-legada" } }),
    );
    almacen.set(
      "senas-vivas.stt-config.v1",
      JSON.stringify({ proveedor: "groq", apiKeys: { groq: "gsk-legada" } }),
    );
    expect(extraerClavesHeredadasAgente()).toEqual({ gemini: "AIza-legada" });
    expect(extraerClavesHeredadasStt()).toEqual({ groq: "gsk-legada" });
  });
});
