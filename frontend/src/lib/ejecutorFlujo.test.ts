import { describe, expect, it, vi } from "vitest";
import type { EstadoFlujo } from "../types";
import { ejecutarFlujo, normalizarUrl, type AdaptadorFlujo } from "./ejecutorFlujo";

function crearAdaptadorPrueba(sobreescribir: Partial<AdaptadorFlujo> = {}): AdaptadorFlujo {
  return {
    enEscritorio: true,
    abrirApp: vi.fn(async (_app, nombre) => `Abierta ${nombre}`),
    cerrarApp: vi.fn(async (app) => `Cerrada ${app}`),
    verificarAppAbierta: vi.fn(async () => false),
    abrirUrl: vi.fn(async (url) => `URL ${url}`),
    enviarTeclas: vi.fn(async (c) => `Teclas ${c}`),
    ejecutarComando: vi.fn(async (cmd) => `Cmd ${cmd}`),
    peticionApi: vi.fn(async () => ({ ok: true, estado: 200, texto: '{"fact":"Dato"}', extraido: "Dato" })),
    hablarTexto: vi.fn(async () => undefined),
    notificar: vi.fn(),
    esperar: vi.fn(async () => undefined),
    horaActual: vi.fn(() => 10),
    ...sobreescribir,
  };
}

describe("lib/ejecutorFlujo", () => {
  it("normaliza URLs con o sin https://", () => {
    expect(normalizarUrl("https://youtube.com")).toBe("https://youtube.com");
    expect(normalizarUrl("youtube.com/watch?v=1")).toBe("https://youtube.com/watch?v=1");
    expect(normalizarUrl("   ")).toBeNull();
  });

  it("sigue la rama Sí o No según el resultado real de una condición (app abierta y hora)", async () => {
    const flujo: EstadoFlujo = {
      nodos: [
        { id: "g", plantilla: "gesto", tipo: "Disparador · gesto", titulo: "BIEN", x: 0, y: 0 },
        { id: "c", plantilla: "condicion", tipo: "Condición", titulo: "¿VS Code abierta?", x: 0, y: 100, config: { tipoCondicion: "app_abierta", aplicacion: "Code.exe", nombreApp: "VS Code" } },
        { id: "si", plantilla: "abrir-url", tipo: "Abrir URL", titulo: "Docs", x: -100, y: 200, config: { url: "docs.python.org" } },
        { id: "no", plantilla: "abrir-app", tipo: "Abrir aplicación", titulo: "VS Code", x: 100, y: 200, config: { aplicacion: "C:\\Code.exe", nombreApp: "VS Code" } },
      ],
      conexiones: [
        { desde: "g", hacia: "c" },
        { desde: "c", hacia: "si", etiqueta: "Sí" },
        { desde: "c", hacia: "no", etiqueta: "No" },
      ],
    };

    const aCerrada = crearAdaptadorPrueba({ verificarAppAbierta: vi.fn(async () => false) });
    await ejecutarFlujo(flujo, aCerrada);
    expect(aCerrada.abrirApp).toHaveBeenCalledWith("C:\\Code.exe", "VS Code", "");
    expect(aCerrada.abrirUrl).not.toHaveBeenCalled();

    const aAbierta = crearAdaptadorPrueba({ verificarAppAbierta: vi.fn(async () => true) });
    await ejecutarFlujo(flujo, aAbierta);
    expect(aAbierta.abrirUrl).toHaveBeenCalledWith("https://docs.python.org", "chrome", true, false);
    expect(aAbierta.abrirApp).not.toHaveBeenCalled();
  });

  it("ejecuta un repetidor N veces sobre la rama conectada", async () => {
    const flujo: EstadoFlujo = {
      nodos: [
        { id: "g", plantilla: "gesto", tipo: "Disparador · gesto", titulo: "BIEN", x: 0, y: 0 },
        { id: "r", plantilla: "repetir", tipo: "Repetir", titulo: "Repetir 3 veces", x: 0, y: 100, config: { veces: 3, pausaEntreMs: 100 } },
        { id: "k", plantilla: "atajo-teclado", tipo: "Atajo de teclado", titulo: "→", x: 0, y: 200, config: { combinacion: "→" } },
      ],
      conexiones: [
        { desde: "g", hacia: "r" },
        { desde: "r", hacia: "k" },
      ],
    };

    const adaptador = crearAdaptadorPrueba();
    await ejecutarFlujo(flujo, adaptador);
    expect(adaptador.enviarTeclas).toHaveBeenCalledTimes(3);
    expect(adaptador.esperar).toHaveBeenCalledTimes(2);
  });

  it("ejecuta un nodo Petición API y encadena {{api}} hacia Hablar y Notificación", async () => {
    const flujo: EstadoFlujo = {
      nodos: [
        { id: "g", plantilla: "gesto", tipo: "Disparador · gesto", titulo: "DATO", x: 0, y: 0 },
        {
          id: "a",
          plantilla: "peticion-api",
          tipo: "Petición API",
          titulo: "GET catfact",
          x: 0,
          y: 100,
          config: {
            metodoApi: "GET",
            url: "https://catfact.ninja/fact",
            extraerApi: "fact",
            mostrarRespuesta: false,
          },
        },
        {
          id: "h",
          plantilla: "hablar",
          tipo: "Hablar texto",
          titulo: "Leer dato",
          x: 0,
          y: 200,
          config: { texto: "Dato curioso: {{api}}" },
        },
      ],
      conexiones: [
        { desde: "g", hacia: "a" },
        { desde: "a", hacia: "h" },
      ],
    };

    const adaptador = crearAdaptadorPrueba({
      peticionApi: vi.fn(async () => ({
        ok: true,
        estado: 200,
        texto: '{"fact":"Los gatos ronronean"}',
        extraido: "Los gatos ronronean",
      })),
    });

    await ejecutarFlujo(flujo, adaptador);
    expect(adaptador.peticionApi).toHaveBeenCalledWith({
      url: "https://catfact.ninja/fact",
      metodo: "GET",
      cabeceras: {},
      cuerpo: "",
      extraer: "fact",
    });
    expect(adaptador.hablarTexto).toHaveBeenCalledWith("Dato curioso: Los gatos ronronean");
  });

  it("ejecuta un nodo Herramienta MCP y encadena {{mcp}} hacia Notificación", async () => {
    const flujo: EstadoFlujo = {
      nodos: [
        { id: "g", plantilla: "gesto", tipo: "Disparador · gesto", titulo: "MCP", x: 0, y: 0 },
        {
          id: "m",
          plantilla: "herramienta-mcp",
          tipo: "Herramienta MCP",
          titulo: "MCP · leer",
          x: 0,
          y: 100,
          config: {
            mcpServidorId: "mcp-1",
            mcpHerramienta: "read_file",
            mcpArgumentos: '{"path":"notas.txt"}',
            mostrarRespuesta: false,
          },
        },
        {
          id: "n",
          plantilla: "notificacion",
          tipo: "Notificación",
          titulo: "Mostrar",
          x: 0,
          y: 200,
          config: { texto: "Archivo: {{mcp}}" },
        },
      ],
      conexiones: [
        { desde: "g", hacia: "m" },
        { desde: "m", hacia: "n" },
      ],
    };

    const ejecutarMcp = vi.fn(async () => ({
      ok: true,
      servidor_id: "mcp-1",
      herramienta: "read_file",
      texto: "Pendiente entregar demo",
      es_error: false,
    }));
    const adaptador = crearAdaptadorPrueba({ ejecutarMcp });
    await ejecutarFlujo(flujo, adaptador);
    expect(ejecutarMcp).toHaveBeenCalledWith("mcp-1", "read_file", { path: "notas.txt" });
    expect(adaptador.notificar).toHaveBeenCalledWith("Archivo: Pendiente entregar demo");
  });
});
