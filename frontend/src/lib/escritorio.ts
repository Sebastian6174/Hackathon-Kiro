// Puente con la app de escritorio Tauri v2: detección en tiempo de ejecución, invocación nativa
// y persistencia local de acciones exclusivas de escritorio (aplicación, teclado, comando, navegador y flujos).
import type { EstadoFlujo, MetodoApi } from "../types";

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
    __TAURI__?: { core?: TauriInternals };
  }
}

export interface SeguridadAtajo {
  confirmar: boolean;
  sostener: boolean;
  confianza: number; // 50..99
}

export type AccionEscritorio =
  | { tipo: "aplicacion"; aplicacion: string; nombreApp: string; argumentos: string; icono?: string | null; seguridad?: SeguridadAtajo }
  | { tipo: "navegador"; navegador: string; urls: string[]; ventanaNueva: boolean; incognito: boolean; seguridad?: SeguridadAtajo }
  | { tipo: "teclado"; combinacion: string; seguridad?: SeguridadAtajo }
  | { tipo: "texto"; texto: string; seguridad?: SeguridadAtajo }
  | { tipo: "comando"; comando: string; seguridad?: SeguridadAtajo }
  | {
      tipo: "api";
      metodo: MetodoApi;
      url: string;
      cabeceras: string;
      cuerpo: string;
      extraer: string;
      mostrarRespuesta: boolean;
      seguridad?: SeguridadAtajo;
    }
  | { tipo: "flujo"; nombre: string; flujoId?: string | null; flujo: EstadoFlujo; seguridad?: SeguridadAtajo };

/** Convierte texto de cabeceras en objeto clave→valor; acepta JSON o líneas `Clave: Valor`. */
export function parsearCabecerasApi(texto: string): Record<string, string> {
  const limpio = texto.trim();
  if (!limpio) return {};
  if (limpio.startsWith("{")) {
    try {
      const parsed = JSON.parse(limpio) as Record<string, unknown>;
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const res: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (k.trim()) res[k.trim()] = String(v ?? "");
        }
        return res;
      }
    } catch {
      // cae al parser por líneas
    }
  }
  const res: Record<string, string> = {};
  for (const linea of limpio.split(/\r?\n/)) {
    const idx = linea.indexOf(":");
    if (idx <= 0) continue;
    const clave = linea.slice(0, idx).trim();
    const valor = linea.slice(idx + 1).trim();
    if (clave) res[clave] = valor;
  }
  return res;
}

export interface AppInstalada {
  id: string;
  nombre: string;
  ruta: string;
  icono: string | null;
}

export interface EventoVozWindows {
  texto: string;
  confianza: number;
  esComando: boolean;
}

export interface RespuestaVozWindows {
  activo: boolean;
  motor: string;
  ultimoEstado: string;
  eventos: EventoVozWindows[];
}

const CLAVE_ACCIONES = "senas-vivas.acciones-escritorio.v1";
let cacheAppsWindows: AppInstalada[] | null = null;
let cacheTokenSesion: string | null = null;
let promesaTokenSesion: Promise<string> | null = null;

/** Obtiene el token criptográfico de sesión generado por Tauri (solo en memoria, nunca en localStorage). */
export async function obtenerTokenSesionEscritorio(): Promise<string> {
  if (cacheTokenSesion !== null) return cacheTokenSesion;
  const invoke = obtenerInvoke();
  if (!invoke) {
    cacheTokenSesion = "";
    return "";
  }
  if (!promesaTokenSesion) {
    promesaTokenSesion = invoke<string>("obtener_token_sesion")
      .then((t) => {
        const limpio = typeof t === "string" ? t.trim() : "";
        cacheTokenSesion = limpio;
        return limpio;
      })
      .catch(() => {
        cacheTokenSesion = "";
        return "";
      });
  }
  return promesaTokenSesion;
}

/** Devuelve el token ya cargado en memoria (o cadena vacía si aún no se solicita o corre en navegador). */
export function obtenerTokenSesionSincrono(): string {
  return cacheTokenSesion ?? "";
}

/** Limpia la caché del token (solo para pruebas unitarias). */
export function _reiniciarCacheTokenSesionParaPruebas(): void {
  cacheTokenSesion = null;
  promesaTokenSesion = null;
}

/** Detecta si la app está corriendo dentro de la ventana nativa de escritorio Tauri. */
export function esAppEscritorio(): boolean {
  if (typeof window === "undefined") return false;
  if ("__TAURI_INTERNALS__" in window && window.__TAURI_INTERNALS__ !== undefined) return true;
  if ("__TAURI__" in window && window.__TAURI__ !== undefined) return true;
  return false;
}

function obtenerInvoke(): TauriInternals["invoke"] | null {
  if (typeof window === "undefined") return null;
  return window.__TAURI_INTERNALS__?.invoke ?? window.__TAURI__?.core?.invoke ?? null;
}

export function listarAccionesEscritorio(): Record<string, AccionEscritorio> {
  try {
    const crudo = window.localStorage.getItem(CLAVE_ACCIONES);
    if (!crudo) return {};
    const parsed = JSON.parse(crudo) as Record<string, AccionEscritorio>;
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

export function obtenerAccionEscritorio(gestoId: string): AccionEscritorio | null {
  return listarAccionesEscritorio()[gestoId] ?? null;
}

export function guardarAccionEscritorio(gestoId: string, accion: AccionEscritorio): void {
  const todas = listarAccionesEscritorio();
  todas[gestoId] = accion;
  try {
    window.localStorage.setItem(CLAVE_ACCIONES, JSON.stringify(todas));
  } catch {
    // Si el almacenamiento se llenó por íconos PNG en base64, reintentamos guardando sin los íconos (se resuelven al vuelo).
    const compactas: Record<string, AccionEscritorio> = {};
    for (const [k, v] of Object.entries(todas)) {
      compactas[k] = v.tipo === "aplicacion" ? { ...v, icono: null } : v;
    }
    try {
      window.localStorage.setItem(CLAVE_ACCIONES, JSON.stringify(compactas));
    } catch {
      throw new Error("No se pudo guardar el atajo porque el almacenamiento local está lleno.");
    }
  }
}

export function borrarAccionEscritorio(gestoId: string): void {
  try {
    const todas = listarAccionesEscritorio();
    if (!(gestoId in todas)) return;
    delete todas[gestoId];
    window.localStorage.setItem(CLAVE_ACCIONES, JSON.stringify(todas));
  } catch {
    /* sin almacenamiento disponible */
  }
}

export function describirAccionEscritorio(accion: AccionEscritorio): string {
  switch (accion.tipo) {
    case "aplicacion":
      return accion.argumentos.trim()
        ? `Abrir ${accion.nombreApp} (${accion.argumentos.trim()})`
        : `Abrir ${accion.nombreApp}`;
    case "navegador":
      return `Abrir ${accion.urls.length} ${accion.urls.length === 1 ? "página" : "páginas"} en ${accion.navegador}`;
    case "teclado":
      return `Atajo ${accion.combinacion}`;
    case "texto":
      return `Mostrar «${accion.texto}»`;
    case "comando":
      return `Comando: ${accion.comando}`;
    case "api":
      return `API ${accion.metodo} ${accion.url}`;
    case "flujo": {
      const pasos = accion.flujo.nodos.filter((n) => n.plantilla !== "gesto").length;
      return `Flujo «${accion.nombre}» (${pasos} ${pasos === 1 ? "paso" : "pasos"})`;
    }
  }
}

const ALIAS_APPS: Record<string, string[]> = {
  vscode: ["visual studio code", "code"],
  word: ["word", "winword", "microsoft word"],
  excel: ["excel", "microsoft excel"],
  explorador: ["explorador de archivos", "explorer"],
  calculadora: ["calculadora", "calc"],
  terminal: ["terminal", "windows terminal", "wt"],
  obs: ["obs studio", "obs64"],
};

function limpiarTexto(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function nombreBaseExe(ruta: string): string {
  const ultimo = ruta.split(/[\\/]/).pop() ?? ruta;
  return limpiarTexto(ultimo.replace(/\.exe$/i, ""));
}

/** Busca una aplicación guardada (por ruta exacta, nombre o alias antiguo como "word"/"vscode") dentro de las apps reales de Windows. */
export function encontrarAppInstalada(
  lista: readonly AppInstalada[],
  idORuta: string,
  nombre?: string,
): AppInstalada | null {
  if (lista.length === 0) return null;
  const claveId = idORuta.trim().toLowerCase();
  if (claveId) {
    const exacta = lista.find((a) => a.id.toLowerCase() === claveId || a.ruta.toLowerCase() === claveId);
    if (exacta) return exacta;
  }

  const candidatos = new Set<string>();
  for (const texto of [nombre ?? "", idORuta]) {
    const limpio = limpiarTexto(texto);
    if (!limpio) continue;
    candidatos.add(limpio);
    for (const alias of ALIAS_APPS[limpio] ?? []) candidatos.add(alias);
  }

  for (const cand of candidatos) {
    const porNombre = lista.find((a) => limpiarTexto(a.nombre) === cand || nombreBaseExe(a.ruta) === cand);
    if (porNombre) return porNombre;
  }
  for (const cand of candidatos) {
    if (cand.length < 3) continue;
    const parcial = lista.find((a) => limpiarTexto(a.nombre).includes(cand));
    if (parcial) return parcial;
  }
  return null;
}

export async function listarAplicacionesWindows(forzar = false): Promise<AppInstalada[]> {
  if (!forzar && cacheAppsWindows !== null) return cacheAppsWindows;
  const invoke = obtenerInvoke();
  if (!invoke) return [];
  const apps = await invoke<AppInstalada[]>("listar_aplicaciones_windows", { forzar });
  cacheAppsWindows = Array.isArray(apps) ? apps : [];
  return cacheAppsWindows;
}

export async function cerrarAplicacionEscritorio(aplicacion: string, nombreApp?: string): Promise<string> {
  const invoke = obtenerInvoke();
  if (!invoke) throw new Error("Cerrar aplicaciones requiere la app de escritorio Iris.");
  return invoke<string>("cerrar_aplicacion", { aplicacion, nombreApp: nombreApp ?? null });
}

export async function verificarAppAbiertaEscritorio(aplicacion: string, nombreApp?: string): Promise<boolean> {
  const invoke = obtenerInvoke();
  if (!invoke) return false;
  return invoke<boolean>("verificar_app_abierta", { aplicacion, nombreApp: nombreApp ?? null });
}

export async function iniciarEscuchaVozWindows(frases: string[]): Promise<string> {
  const invoke = obtenerInvoke();
  if (!invoke) throw new Error("El motor de voz nativo requiere la app de escritorio.");
  return invoke<string>("iniciar_escucha_voz_windows", { frases });
}

export async function leerEventosVozWindows(): Promise<RespuestaVozWindows> {
  const invoke = obtenerInvoke();
  if (!invoke) return { activo: false, motor: "", ultimoEstado: "", eventos: [] };
  return invoke<RespuestaVozWindows>("leer_eventos_voz_windows");
}

export async function detenerEscuchaVozWindows(): Promise<void> {
  const invoke = obtenerInvoke();
  if (!invoke) return;
  await invoke("detener_escucha_voz_windows").catch(() => undefined);
}

export async function ventanaMinimizar(): Promise<void> {
  const invoke = obtenerInvoke();
  if (!invoke) return;
  await invoke("ventana_minimizar").catch(() => undefined);
}

export async function ventanaAlternarMaximizar(): Promise<boolean> {
  const invoke = obtenerInvoke();
  if (!invoke) return false;
  return invoke<boolean>("ventana_alternar_maximizar").catch(() => false);
}

export async function ventanaEstaMaximizada(): Promise<boolean> {
  const invoke = obtenerInvoke();
  if (!invoke) return false;
  return invoke<boolean>("ventana_esta_maximizada").catch(() => false);
}

export async function ventanaCerrar(): Promise<void> {
  const invoke = obtenerInvoke();
  if (!invoke) return;
  await invoke("ventana_cerrar").catch(() => undefined);
}

export async function ventanaIniciarArrastre(): Promise<void> {
  const invoke = obtenerInvoke();
  if (!invoke) return;
  await invoke("ventana_iniciar_arrastre").catch(() => undefined);
}

/** Muestra un cartel flotante TopMost (encima de todas las ventanas de Windows) sin robar foco. */
export async function mostrarTextoFlotanteEscritorio(
  titulo: string,
  texto: string,
  duracionMs = 4200,
): Promise<void> {
  const invoke = obtenerInvoke();
  if (!invoke) return;
  await invoke("mostrar_texto_flotante_windows", { titulo, texto, duracionMs }).catch(() => undefined);
}

/** Muestra una ventana flotante TopMost encima de todo el PC para confirmar o cancelar antes de ejecutar. */
export async function confirmarFlotanteEscritorio(
  titulo: string,
  detalle: string,
  segundos = 4,
): Promise<boolean> {
  const invoke = obtenerInvoke();
  if (!invoke) return true;
  return invoke<boolean>("confirmar_flotante_windows", { titulo, detalle, segundos }).catch(() => false);
}

export async function leerAtajosGlobalesWindows(): Promise<string[]> {
  const invoke = obtenerInvoke();
  if (!invoke) return [];
  return invoke<string[]>("leer_atajos_globales_windows").catch(() => []);
}

export async function leerEventosPulsoWindows(): Promise<string[]> {
  const invoke = obtenerInvoke();
  if (!invoke) return [];
  return invoke<string[]>("leer_eventos_pulso_windows").catch(() => []);
}

export async function configurarAtajosGlobalesWindows(hotkeys: {
  escucha: string;
  voz: string;
  camara: string;
}): Promise<void> {
  const invoke = obtenerInvoke();
  if (!invoke) return;
  await invoke("configurar_atajos_globales_windows", hotkeys).catch(() => undefined);
}

export async function configurarAtajoPulsoWindows(pulso: string): Promise<void> {
  const invoke = obtenerInvoke();
  if (!invoke) return;
  await invoke("configurar_atajo_pulso_windows", { pulso }).catch(() => undefined);
}

export async function actualizarPildoraPulsoWindows(
  visible: boolean,
  estado: "escuchando" | "procesando" | "confirmar" | "error" | "inactivo",
  detalle: string,
  textoUsuario = "",
  minimizada = false,
): Promise<void> {
  const invoke = obtenerInvoke();
  if (!invoke) return;
  await invoke("actualizar_pildora_pulso_windows", {
    visible,
    estado,
    detalle,
    textoUsuario,
    minimizada,
  }).catch(() => undefined);
}

export async function obtenerAutoinicioWindows(): Promise<boolean> {
  const invoke = obtenerInvoke();
  if (!invoke) return false;
  return invoke<boolean>("obtener_autoinicio_windows").catch(() => false);
}

export async function configurarAutoinicioWindows(habilitar: boolean): Promise<boolean> {
  const invoke = obtenerInvoke();
  if (!invoke) throw new Error("El auto-inicio requiere la app de escritorio Iris.");
  return invoke<boolean>("configurar_autoinicio_windows", { habilitar });
}

export async function ejecutarAccionEscritorio(accion: AccionEscritorio): Promise<string> {
  if (accion.tipo === "flujo") {
    throw new Error("Los flujos se ejecutan mediante ejecutarFlujo.");
  }
  if (accion.tipo === "api") {
    throw new Error("Las peticiones API se ejecutan mediante ejecutarPeticionApi.");
  }
  const invoke = obtenerInvoke();
  if (!invoke) {
    throw new Error("Esta acción requiere la app de escritorio Iris.");
  }
  switch (accion.tipo) {
    case "aplicacion":
      return invoke<string>("ejecutar_aplicacion", {
        aplicacion: accion.aplicacion,
        argumentos: accion.argumentos,
      });
    case "navegador":
      return invoke<string>("abrir_en_navegador", {
        navegador: accion.navegador,
        urls: accion.urls,
        ventanaNueva: accion.ventanaNueva,
        incognito: accion.incognito,
      });
    case "teclado":
      return invoke<string>("enviar_atajo_teclado", {
        combinacion: accion.combinacion,
      });
    case "texto":
      return `Texto: «${accion.texto}»`;
    case "comando":
      return invoke<string>("ejecutar_comando_sistema", {
        comando: accion.comando,
      });
  }
}
