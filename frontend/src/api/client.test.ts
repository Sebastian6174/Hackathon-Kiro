// Persona 1 · Frontend · spec frontend-app
// Tarea 14. Pruebas del cliente HTTP con fetch simulado.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  armarUrl,
  asociarAccion,
  crearGesto,
  crearSena,
  ejecutarAccion,
  historialAcciones,
  listarGestos,
  ErrorApi,
  listarSenas,
  reconocer,
  reconocerGesto,
  sintetizarVoz,
  TIEMPO_MAXIMO_MS,
  urlBase,
  validarSena,
} from "./client";

const secuencia = { cuadros: [{ t_ms: 0, pose: null, mano_izquierda: null, mano_derecha: null }] };

function json(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json" } });
}

describe("api/client", () => {
  const fetchSimulado = vi.fn();

  beforeEach(() => {
    fetchSimulado.mockReset();
    vi.stubGlobal("fetch", fetchSimulado);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("usa http://localhost:8000 por defecto y respeta VITE_API_URL sin barra final", () => {
    vi.stubEnv("VITE_API_URL", "");
    expect(urlBase()).toBe("http://localhost:8000");
    vi.stubEnv("VITE_API_URL", "http://api.test:9000/");
    expect(armarUrl("/senas")).toBe("http://api.test:9000/senas");
  });

  it("arma la consulta solo con los filtros presentes", async () => {
    vi.stubEnv("VITE_API_URL", "");
    fetchSimulado.mockImplementation(() => Promise.resolve(json([])));
    await listarSenas({ estado: "validada", dominio: "cita_medica" });
    expect(fetchSimulado.mock.calls[0]?.[0]).toBe("http://localhost:8000/senas?estado=validada&dominio=cita_medica");
    await listarSenas();
    expect(fetchSimulado.mock.calls[1]?.[0]).toBe("http://localhost:8000/senas");
  });

  it("envía JSON y X-Usuario-Id donde el contrato lo pide", async () => {
    fetchSimulado.mockResolvedValue(json({ id: "x" }, 201));
    await crearSena({ glosa: "DOLOR", grabaciones: [secuencia] }, "u_1");
    const [, init] = fetchSimulado.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "Content-Type": "application/json", "X-Usuario-Id": "u_1" });
    fetchSimulado.mockResolvedValue(json({ id: "x" }));
    await validarSena("abc", "u_2");
    expect(fetchSimulado.mock.calls[1]?.[0]).toContain("/senas/abc/validar");
  });

  it("traduce {codigo, mensaje} a ErrorApi con el mensaje en español", async () => {
    fetchSimulado.mockResolvedValue(json({ codigo: "autovalidacion", mensaje: "No puedes validar tu propia seña" }, 403));
    await expect(validarSena("abc", "u_1")).rejects.toMatchObject({
      name: "ErrorApi",
      codigo: "autovalidacion",
      estado: 403,
      message: "No puedes validar tu propia seña",
    });
  });

  it("usa un mensaje genérico cuando el error no trae el formato del contrato", async () => {
    fetchSimulado.mockResolvedValue(new Response("<html>", { status: 502 }));
    const error = await reconocer(secuencia).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorApi);
    expect((error as ErrorApi).codigo).toBe("error_http");
  });

  it("aborta a los 3 s y responde tiempo_agotado", async () => {
    vi.useFakeTimers();
    fetchSimulado.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_, rechazar) => {
          init.signal?.addEventListener("abort", () => rechazar(new DOMException("abortado", "AbortError")));
        }),
    );
    const resultado = reconocer(secuencia).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(TIEMPO_MAXIMO_MS);
    const error = await resultado;
    expect(error).toBeInstanceOf(ErrorApi);
    expect((error as ErrorApi).codigo).toBe("tiempo_agotado");
  });

  it("responde sin_conexion cuando fetch falla en POST sin duplicar la petición", async () => {
    fetchSimulado.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(reconocer(secuencia)).rejects.toMatchObject({ codigo: "sin_conexion" });
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
  });

  it("reintenta una vez las lecturas GET ante un fallo transitorio de red", async () => {
    fetchSimulado.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(json([]));
    const senas = await listarSenas();
    expect(senas).toEqual([]);
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
  });

  it("devuelve el audio de /voz como Blob", async () => {
    fetchSimulado.mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const audio = await sintetizarVoz({ texto: "Hola" });
    expect(audio.size).toBe(3);
  });
});

describe("api/client · playground", () => {
  const fetchSimulado = vi.fn();
  beforeEach(() => {
    fetchSimulado.mockReset();
    vi.stubGlobal("fetch", fetchSimulado);
    vi.stubEnv("VITE_API_URL", "");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("llama a cada endpoint con método, ruta y X-Usuario-Id del contrato", async () => {
    fetchSimulado.mockImplementation(() => Promise.resolve(json([])));
    await listarGestos("u_1");
    await crearGesto({ nombre: "PALMA", grabaciones: [secuencia, secuencia, secuencia, secuencia, secuencia] }, "u_1");
    await reconocerGesto(secuencia, "u_1");
    await asociarAccion("g1", { tipo: "texto", texto: "Hola", modo: "pantalla_grande" }, "u_1");
    await ejecutarAccion("a1", { confirmado: true }, "u_1");
    await historialAcciones("u_1", 10);
    const llamadas = fetchSimulado.mock.calls as [string, RequestInit][];
    expect(llamadas.map(([url, init]) => `${init.method} ${url.replace("http://localhost:8000", "")}`)).toEqual([
      "GET /gestos",
      "POST /gestos",
      "POST /gestos/reconocer",
      "PUT /gestos/g1/accion",
      "POST /acciones/a1/ejecutar",
      "GET /acciones/historial?limite=10",
    ]);
    for (const [, init] of llamadas) expect(init.headers).toMatchObject({ "X-Usuario-Id": "u_1" });
    expect(JSON.parse(llamadas[4]![1].body as string)).toMatchObject({ confirmado: true, cancelado: false });
  });

  it("un 404 sin cuerpo del contrato queda como error_http con estado 404", async () => {
    fetchSimulado.mockResolvedValue(json({ detail: "Not Found" }, 404));
    await expect(listarGestos("u_1")).rejects.toMatchObject({ codigo: "error_http", estado: 404 });
  });
});