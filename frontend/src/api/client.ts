// Persona 1 · Frontend · spec frontend-app
// Tarea 14. Una función tipada por endpoint de lsc-core (contracts/openapi.yaml).
// Tiempo máximo de 3 s con AbortController. Los errores {codigo, mensaje} se vuelven ErrorApi.
import { obtenerTokenSesionEscritorio } from "../lib/escritorio";
import { MODO_DEMO, mocks } from "./mocks";
import type {
  Accion,
  Frase,
  Gesto,
  GestoNuevo,
  PeticionEjecucion,
  RegistroHistorial,
  ResultadoEjecucion,
  ResultadoGesto,
  FiltroSenas,
  PeticionFrase,
  PeticionVoz,
  ResultadoReconocer,
  Secuencia,
  Sena,
  SenaCreada,
  SenaNueva,
} from "./types";

export const URL_API_POR_DEFECTO = "http://localhost:8000";
export const URL_API_ESCRITORIO_EMBEBIDO = "http://127.0.0.1:18765";
export const TIEMPO_MAXIMO_MS = 10000;
/** Llamadas que mueven más datos o esperan al LLM y a Polly: enviar 5 grabaciones, formar la frase y sintetizar voz. */
export const TIEMPO_LARGO_MS = 25000;
/** Tiempo acotado para /voz: si Polly tarda demasiado, se usa la voz instantánea del navegador. */
export const TIEMPO_VOZ_MS = 2200;
const ESPERA_REINTENTO_GET_MS = 350;

const MENSAJE_RED = "No pudimos conectar con el servidor. Revisa que esté encendido e inténtalo de nuevo.";
const MENSAJE_TIEMPO = "El servidor tardó demasiado en responder. Inténtalo de nuevo.";
const MENSAJE_GENERICO = "Algo salió mal al hablar con el servidor.";

/** Error de la API con el código del contrato y un mensaje en español listo para mostrar. */
export class ErrorApi extends globalThis.Error {
  readonly codigo: string;
  readonly estado: number;

  constructor(codigo: string, mensaje: string, estado = 0) {
    super(mensaje);
    this.name = "ErrorApi";
    this.codigo = codigo;
    this.estado = estado;
  }
}

export function urlBase(): string {
  if (typeof window !== "undefined" && window.location) {
    const { hostname, protocol } = window.location;
    if (hostname === "tauri.localhost" || protocol === "tauri:") {
      return URL_API_ESCRITORIO_EMBEBIDO;
    }
  }
  const valor = import.meta.env.VITE_API_URL;
  let base = typeof valor === "string" && valor.trim() !== "" ? valor.trim() : URL_API_POR_DEFECTO;
  while (base.endsWith("/")) {
    base = base.slice(0, -1);
  }
  return base;
}

export function armarUrl(ruta: string, consulta?: Record<string, string | undefined>): string {
  const url = `${urlBase()}${ruta}`;
  const params = new URLSearchParams();
  for (const [clave, valor] of Object.entries(consulta ?? {})) {
    if (valor !== undefined && valor !== "") params.set(clave, valor);
  }
  const texto = params.toString();
  return texto === "" ? url : `${url}?${texto}`;
}

interface Opciones {
  metodo?: "GET" | "POST" | "PUT" | "DELETE";
  cuerpo?: unknown;
  usuarioId?: string;
  consulta?: Record<string, string | undefined>;
  /** Tiempo máximo de esta llamada; por defecto TIEMPO_MAXIMO_MS. */
  tiempoMaximoMs?: number;
}

function esError(valor: unknown): valor is { codigo: string; mensaje: string } {
  return (
    typeof valor === "object" &&
    valor !== null &&
    typeof (valor as Record<string, unknown>).codigo === "string" &&
    typeof (valor as Record<string, unknown>).mensaje === "string"
  );
}

async function leerError(respuesta: Response): Promise<ErrorApi> {
  try {
    const datos: unknown = await respuesta.json();
    if (esError(datos)) return new ErrorApi(datos.codigo, datos.mensaje, respuesta.status);
  } catch {
    // cuerpo vacío o que no es JSON: se usa el mensaje genérico
  }
  return new ErrorApi("error_http", MENSAJE_GENERICO, respuesta.status);
}

/** Devuelve los subprotocolos WebSocket con autenticación de sesión cuando existe token activo. */
export function subprotocolosWebSocketSesion(token?: string): string[] | undefined {
  const limpio = (token ?? "").trim();
  if (!limpio) return undefined;
  return ["iris-v1", `iris-auth.${limpio}`];
}

async function intentarPedir(ruta: string, opciones: Opciones): Promise<Response> {
  const control = new AbortController();
  const temporizador = setTimeout(() => control.abort(), opciones.tiempoMaximoMs ?? TIEMPO_MAXIMO_MS);
  const encabezados: Record<string, string> = {};
  if (opciones.cuerpo !== undefined) encabezados["Content-Type"] = "application/json";
  if (opciones.usuarioId !== undefined) encabezados["X-Usuario-Id"] = opciones.usuarioId;
  const tokenSesion = await obtenerTokenSesionEscritorio();
  if (tokenSesion) encabezados["X-Iris-Token"] = tokenSesion;
  try {
    const respuesta = await fetch(armarUrl(ruta, opciones.consulta), {
      method: opciones.metodo ?? "GET",
      headers: encabezados,
      body: opciones.cuerpo === undefined ? undefined : JSON.stringify(opciones.cuerpo),
      signal: control.signal,
    });
    if (!respuesta.ok) throw await leerError(respuesta);
    return respuesta;
  } catch (e) {
    if (e instanceof ErrorApi) throw e;
    if (control.signal.aborted) throw new ErrorApi("tiempo_agotado", MENSAJE_TIEMPO);
    throw new ErrorApi("sin_conexion", MENSAJE_RED);
  } finally {
    clearTimeout(temporizador);
  }
}

async function pedir(ruta: string, opciones: Opciones = {}): Promise<Response> {
  const esLectura = (opciones.metodo ?? "GET") === "GET";
  try {
    return await intentarPedir(ruta, opciones);
  } catch (e) {
    const recuperable = e instanceof ErrorApi && (e.codigo === "tiempo_agotado" || e.codigo === "sin_conexion");
    if (!esLectura || !recuperable) throw e;
    await new Promise((r) => setTimeout(r, ESPERA_REINTENTO_GET_MS));
    return intentarPedir(ruta, opciones);
  }
}

async function pedirJson<T>(ruta: string, opciones: Opciones = {}): Promise<T> {
  const respuesta = await pedir(ruta, opciones);
  return (await respuesta.json()) as T;
}

// ───────────── Endpoints ─────────────

export async function reconocer(secuencia: Secuencia): Promise<ResultadoReconocer> {
  if (MODO_DEMO) return mocks.reconocer;
  return pedirJson<ResultadoReconocer>("/reconocer", { metodo: "POST", cuerpo: secuencia });
}

export async function crearSena(nueva: SenaNueva, usuarioId: string): Promise<SenaCreada> {
  if (MODO_DEMO) return mocks.senaCreada;
  return pedirJson<SenaCreada>("/senas", { metodo: "POST", cuerpo: nueva, usuarioId, tiempoMaximoMs: TIEMPO_LARGO_MS });
}

export async function listarSenas(filtro: FiltroSenas = {}): Promise<Sena[]> {
  if (MODO_DEMO) return mocks.senas;
  return pedirJson<Sena[]>("/senas", { consulta: { estado: filtro.estado, dominio: filtro.dominio } });
}

/** Trabajo futuro: validación comunitaria. Ninguna pantalla lo usa por ahora. */
export async function validarSena(id: string, usuarioId: string): Promise<Sena> {
  if (MODO_DEMO) return mocks.senaValidada;
  return pedirJson<Sena>(`/senas/${encodeURIComponent(id)}/validar`, { metodo: "POST", usuarioId });
}

export async function obtenerReferencia(id: string): Promise<Secuencia> {
  if (MODO_DEMO) return mocks.referencia;
  return pedirJson<Secuencia>(`/senas/${encodeURIComponent(id)}/referencia`);
}

export async function eliminarSena(id: string): Promise<void> {
  if (MODO_DEMO) return;
  await pedir(`/senas/${encodeURIComponent(id)}`, { metodo: "DELETE" });
}

export async function formarFrase(peticion: PeticionFrase): Promise<Frase> {
  if (MODO_DEMO) return mocks.frase;
  return pedirJson<Frase>("/frase", { metodo: "POST", cuerpo: peticion, tiempoMaximoMs: TIEMPO_LARGO_MS });
}

/** Devuelve el audio MP3. Si responde 503 (voz_no_disponible) la app usa speechSynthesis. */
export async function sintetizarVoz(peticion: PeticionVoz): Promise<Blob> {
  if (MODO_DEMO) throw new ErrorApi("voz_no_disponible", "La voz del servidor no está disponible; usa la del navegador.", 503);
  const respuesta = await pedir("/voz", { metodo: "POST", cuerpo: peticion, tiempoMaximoMs: TIEMPO_VOZ_MS });
  return respuesta.blob();
}

/** Síntesis WAV 100 % offline desde Windows SAPI5 para enrutar audio real a un micrófono virtual (VB-CABLE). */
export async function sintetizarVozLocal(peticion: PeticionVoz): Promise<Blob> {
  if (MODO_DEMO) throw new ErrorApi("voz_local_no_disponible", "La voz local no está disponible en modo demo.", 503);
  const respuesta = await pedir("/voz/local", { metodo: "POST", cuerpo: peticion, tiempoMaximoMs: TIEMPO_MAXIMO_MS });
  return respuesta.blob();
}

/** Síntesis con voces neurales gratuitas (edge-tts: Salomé/Gonzalo CO, Dalia/Jorge MX, Elena AR, Elvira ES) o respaldo offline. */
export async function sintetizarVozNatural(peticion: {
  texto: string;
  voz?: string;
  velocidad?: string;
}): Promise<Blob> {
  if (MODO_DEMO) throw new ErrorApi("voz_no_disponible", "La voz natural no está disponible en modo demo.", 503);
  const respuesta = await pedir("/voz/natural", {
    metodo: "POST",
    cuerpo: {
      texto: peticion.texto,
      voz: peticion.voz ?? "es-CO-SalomeNeural",
      velocidad: peticion.velocidad ?? "+0%",
    },
    tiempoMaximoMs: TIEMPO_MAXIMO_MS,
  });
  return respuesta.blob();
}

// ───────────── Playground (gestos y acciones) ─────────────
export async function listarGestos(usuarioId: string): Promise<Gesto[]> {
  return pedirJson<Gesto[]>("/gestos", { usuarioId });
}

export async function crearGesto(nuevo: GestoNuevo, usuarioId: string): Promise<Gesto> {
  return pedirJson<Gesto>("/gestos", { metodo: "POST", cuerpo: nuevo, usuarioId, tiempoMaximoMs: TIEMPO_LARGO_MS });
}

export async function eliminarGesto(gestoId: string, usuarioId: string): Promise<void> {
  await pedir(`/gestos/${encodeURIComponent(gestoId)}`, { metodo: "DELETE", usuarioId });
}

export async function obtenerReferenciaGesto(gestoId: string, usuarioId: string): Promise<Secuencia> {
  return pedirJson<Secuencia>(`/gestos/${encodeURIComponent(gestoId)}/referencia`, { usuarioId });
}

export async function reconocerGesto(secuencia: Secuencia, usuarioId: string): Promise<ResultadoGesto> {
  return pedirJson<ResultadoGesto>("/gestos/reconocer", { metodo: "POST", cuerpo: secuencia, usuarioId });
}

export async function asociarAccion(gestoId: string, accion: Accion, usuarioId: string): Promise<Gesto> {
  return pedirJson<Gesto>(`/gestos/${encodeURIComponent(gestoId)}/accion`, { metodo: "PUT", cuerpo: accion, usuarioId });
}

/** Webhook y pipeline responden `requiere_confirmacion` la primera vez; se repite con `confirmado: true` o `cancelado: true`. */
export async function ejecutarAccion(accionId: string, peticion: PeticionEjecucion, usuarioId: string): Promise<ResultadoEjecucion> {
  return pedirJson<ResultadoEjecucion>(`/acciones/${encodeURIComponent(accionId)}/ejecutar`, {
    metodo: "POST",
    cuerpo: { confirmado: false, cancelado: false, ...peticion },
    usuarioId,
    tiempoMaximoMs: TIEMPO_LARGO_MS,
  });
}

export async function historialAcciones(usuarioId: string, limite?: number): Promise<RegistroHistorial[]> {
  return pedirJson<RegistroHistorial[]>("/acciones/historial", {
    usuarioId,
    consulta: { limite: limite === undefined ? undefined : String(limite) },
  });
}

// ───────────── Peticiones API / Webhooks (sin CORS, vía backend) ─────────────
export interface PeticionApiRequest {
  url: string;
  metodo?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  cabeceras?: Record<string, string>;
  cuerpo?: string;
  extraer?: string;
  timeout_s?: number;
}

export interface RespuestaApiHttp {
  ok: boolean;
  estado: number;
  texto: string;
  extraido: string;
}

export async function ejecutarPeticionApi(peticion: PeticionApiRequest): Promise<RespuestaApiHttp> {
  return pedirJson<RespuestaApiHttp>("/api/peticion", {
    metodo: "POST",
    cuerpo: {
      metodo: "GET",
      cabeceras: {},
      cuerpo: "",
      extraer: "",
      timeout_s: 12,
      ...peticion,
    },
    tiempoMaximoMs: TIEMPO_LARGO_MS,
  });
}

// ───────────── Cámara virtual con subtítulos en vivo (pyvirtualcam) ─────────────
export interface EstadoCamaraVirtualApi {
  disponible: boolean;
  pyvirtualcam_instalado: boolean;
  driver_detectado: string | null;
  activa: boolean;
  dispositivo: string;
  ancho: number;
  alto: number;
  fps: number;
  cuadros_enviados: number;
  mensaje: string;
}

export async function obtenerEstadoCamaraVirtual(): Promise<EstadoCamaraVirtualApi> {
  return pedirJson<EstadoCamaraVirtualApi>("/camara-virtual/estado");
}

// ───────────── Fase 1–3: Cliente MCP y Agente IA Multi-Modelo (Skydive) ─────────────
export interface HerramientaMcpApi {
  nombre: string;
  descripcion: string;
  esquema_entrada: Record<string, unknown>;
}

export interface ServidorMcpApi {
  id: string;
  nombre: string;
  transporte: "stdio" | "http";
  activo: boolean;
  comando: string;
  argumentos: string[];
  entorno: Record<string, string>;
  url: string;
  cabeceras: Record<string, string>;
  herramientas: HerramientaMcpApi[];
}

export interface ServidorMcpNuevoApi {
  id?: string;
  nombre: string;
  transporte: "stdio" | "http";
  activo?: boolean;
  comando?: string;
  argumentos?: string[];
  entorno?: Record<string, string>;
  url?: string;
  cabeceras?: Record<string, string>;
}

export interface ResultadoMcpApi {
  ok: boolean;
  servidor_id: string;
  herramienta: string;
  texto: string;
  es_error: boolean;
}

export type ProveedorAgenteId = "gemini" | "claude" | "openai" | "openrouter" | "ollama";

export interface ModeloAgenteOpcion {
  id: string;
  etiqueta: string;
  nota: string;
}

export interface ProveedorAgenteInfo {
  id: ProveedorAgenteId;
  nombre: string;
  env_var: string;
  requiere_clave: boolean;
  tiene_clave_env: boolean;
  tiene_clave_boveda?: boolean;
  modelos: string[];
  modelos_detalle?: ModeloAgenteOpcion[];
  defecto: string;
  soporta_vision: boolean;
}

export interface EstadoClaveBovedaApi {
  configurada: boolean;
  enmascarada: string;
  cifrado?: string;
}

export interface EstadoBovedaClavesApi {
  cifrado: string;
  modelo: Record<string, EstadoClaveBovedaApi>;
  stt: Record<string, EstadoClaveBovedaApi>;
}

export interface RespuestaModelosAgenteApi {
  origen: "api" | "catalogo";
  modelos: ModeloAgenteOpcion[];
  aviso: string;
}

export interface PeticionAgenteApi {
  objetivo: string;
  proveedor: ProveedorAgenteId;
  modelo: string;
  api_key?: string;
  ollama_url?: string;
  modo_skydive?: boolean;
  usar_mcp?: boolean;
  confirmar_acciones?: boolean;
  max_pasos?: number;
}

export interface PasoAgenteResumenApi {
  tipo: string;
  detalle: string;
  herramienta: string;
  resultado: string;
}

export interface RespuestaAgenteApi {
  ok: boolean;
  respuesta: string;
  pasos: PasoAgenteResumenApi[];
  detenido: boolean;
}

export interface CapturaPantallaApi {
  ancho_real: number;
  alto_real: number;
  ventana_activa: string;
  ventanas_abiertas: string[];
  imagen_b64: string;
}

export async function listarServidoresMcp(): Promise<ServidorMcpApi[]> {
  return pedirJson<ServidorMcpApi[]>("/mcp/servidores");
}

export async function guardarServidorMcp(nuevo: ServidorMcpNuevoApi): Promise<ServidorMcpApi> {
  return pedirJson<ServidorMcpApi>("/mcp/servidores", { metodo: "POST", cuerpo: nuevo });
}

export async function eliminarServidorMcp(servidorId: string): Promise<void> {
  await pedir(`/mcp/servidores/${encodeURIComponent(servidorId)}`, { metodo: "DELETE" });
}

export async function descubrirHerramientasMcp(servidorId: string): Promise<HerramientaMcpApi[]> {
  return pedirJson<HerramientaMcpApi[]>(`/mcp/servidores/${encodeURIComponent(servidorId)}/herramientas`, {
    metodo: "POST",
    tiempoMaximoMs: TIEMPO_LARGO_MS,
  });
}

export async function ejecutarHerramientaMcp(
  servidorId: string,
  herramienta: string,
  argumentos: Record<string, unknown> = {},
): Promise<ResultadoMcpApi> {
  return pedirJson<ResultadoMcpApi>("/mcp/ejecutar", {
    metodo: "POST",
    cuerpo: { servidor_id: servidorId, herramienta, argumentos },
    tiempoMaximoMs: TIEMPO_LARGO_MS,
  });
}

export async function listarProveedoresAgente(): Promise<ProveedorAgenteInfo[]> {
  return pedirJson<ProveedorAgenteInfo[]>("/agente/proveedores");
}

export async function descubrirModelosAgente(
  proveedor: ProveedorAgenteId,
  apiKey = "",
  ollamaUrl = "http://127.0.0.1:11434",
): Promise<RespuestaModelosAgenteApi> {
  return pedirJson<RespuestaModelosAgenteApi>("/agente/modelos", {
    metodo: "POST",
    cuerpo: { proveedor, api_key: apiKey, ollama_url: ollamaUrl },
    tiempoMaximoMs: TIEMPO_LARGO_MS,
  });
}

export async function obtenerPantallaAgente(): Promise<CapturaPantallaApi> {
  return pedirJson<CapturaPantallaApi>("/agente/pantalla");
}

export async function ejecutarAgenteRest(peticion: PeticionAgenteApi): Promise<RespuestaAgenteApi> {
  return pedirJson<RespuestaAgenteApi>("/agente/ejecutar", {
    metodo: "POST",
    cuerpo: peticion,
    tiempoMaximoMs: 60_000,
  });
}

export async function detenerAgente(): Promise<void> {
  await pedir("/agente/detener", { metodo: "POST" });
}

export async function listarClavesBoveda(): Promise<EstadoBovedaClavesApi> {
  return pedirJson<EstadoBovedaClavesApi>("/seguridad/claves");
}

export async function guardarClaveBoveda(
  categoria: "modelo" | "stt",
  proveedor: string,
  valor: string,
): Promise<EstadoClaveBovedaApi> {
  return pedirJson<EstadoClaveBovedaApi>(
    `/seguridad/claves/${encodeURIComponent(categoria)}/${encodeURIComponent(proveedor)}`,
    { metodo: "PUT", cuerpo: { valor } },
  );
}

export async function eliminarClaveBoveda(
  categoria: "modelo" | "stt",
  proveedor: string,
): Promise<void> {
  await pedir(
    `/seguridad/claves/${encodeURIComponent(categoria)}/${encodeURIComponent(proveedor)}`,
    { metodo: "DELETE" },
  );
}

export function urlWebSocketAgente(): string {
  const base = urlBase();
  const wsBase = base.startsWith("https://")
    ? base.replace(/^https:/, "wss:")
    : base.replace(/^http:/, "ws:");
  return `${wsBase}/agente/sesion`;
}