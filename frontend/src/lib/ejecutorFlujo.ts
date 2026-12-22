// Motor real de ejecución de flujos visuales (apps, URLs, búsquedas, teclado, texto/voz, esperas, condiciones y repetidores).
import {
  ejecutarAgenteRest,
  ejecutarHerramientaMcp,
  ejecutarPeticionApi,
  type PeticionApiRequest,
  type RespuestaApiHttp,
  type ResultadoMcpApi,
} from "../api/client";
import { leerConfigAgente } from "./agenteConfig";
import { hablar } from "../speech/speak";
import type { EstadoFlujo, NodoFlujo } from "../types";
import {
  cerrarAplicacionEscritorio,
  ejecutarAccionEscritorio,
  esAppEscritorio,
  mostrarTextoFlotanteEscritorio,
  parsearCabecerasApi,
  verificarAppAbiertaEscritorio,
} from "./escritorio";

const MAX_PASOS_EJECUCION = 60;

export interface AdaptadorFlujo {
  enEscritorio: boolean;
  abrirApp: (aplicacion: string, nombreApp: string, argumentos: string) => Promise<string>;
  cerrarApp: (aplicacion: string, nombreApp?: string) => Promise<string>;
  verificarAppAbierta: (aplicacion: string, nombreApp?: string) => Promise<boolean>;
  abrirUrl: (url: string, navegador: string, ventanaNueva: boolean, incognito: boolean) => Promise<string>;
  enviarTeclas: (combinacion: string) => Promise<string>;
  ejecutarComando: (comando: string) => Promise<string>;
  peticionApi: (req: PeticionApiRequest) => Promise<RespuestaApiHttp>;
  ejecutarMcp?: (servidorId: string, herramienta: string, args: Record<string, unknown>) => Promise<ResultadoMcpApi>;
  ejecutarAgente?: (objetivo: string, modoSkydive: boolean) => Promise<string>;
  hablarTexto: (texto: string) => Promise<void>;
  notificar: (texto: string) => void;
  esperar: (ms: number) => Promise<void>;
  horaActual: () => number;
}

export interface ResultadoEjecucionFlujo {
  pasosEjecutados: number;
  mensajes: string[];
}

export function normalizarUrl(valor: string): string | null {
  const limpia = valor.trim();
  if (!limpia) return null;
  if (/^https?:\/\//i.test(limpia)) return limpia;
  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/i.test(limpia)) return `https://${limpia}`;
  return null;
}

export function crearAdaptadorReal(avisar: (texto: string) => void): AdaptadorFlujo {
  const enEscritorio = esAppEscritorio();
  return {
    enEscritorio,
    abrirApp: (aplicacion, nombreApp, argumentos) =>
      ejecutarAccionEscritorio({ tipo: "aplicacion", aplicacion, nombreApp, argumentos }),
    cerrarApp: (aplicacion, nombreApp) => cerrarAplicacionEscritorio(aplicacion, nombreApp),
    verificarAppAbierta: (aplicacion, nombreApp) => verificarAppAbiertaEscritorio(aplicacion, nombreApp),
    abrirUrl: async (url, navegador, ventanaNueva, incognito) => {
      if (enEscritorio) {
        return ejecutarAccionEscritorio({
          tipo: "navegador",
          navegador: navegador || "default",
          urls: [url],
          ventanaNueva,
          incognito,
        });
      }
      window.open(url, "_blank", "noopener,noreferrer");
      return `Abierta ${url}`;
    },
    enviarTeclas: (combinacion) => ejecutarAccionEscritorio({ tipo: "teclado", combinacion }),
    ejecutarComando: (comando) => ejecutarAccionEscritorio({ tipo: "comando", comando }),
    peticionApi: (req) => ejecutarPeticionApi(req),
    ejecutarMcp: (servidorId, herramienta, args) => ejecutarHerramientaMcp(servidorId, herramienta, args),
    ejecutarAgente: async (objetivo, modoSkydive) => {
      const cfg = leerConfigAgente();
      const res = await ejecutarAgenteRest({
        objetivo,
        proveedor: cfg.proveedor,
        modelo: cfg.modelo,
        api_key: cfg.apiKeys[cfg.proveedor] ?? "",
        ollama_url: cfg.ollamaUrl,
        modo_skydive: modoSkydive,
        usar_mcp: cfg.usarMcp,
        confirmar_acciones: false,
        max_pasos: cfg.maxPasos,
      });
      if (!res.ok) throw new Error(res.respuesta || "El agente no pudo completar la orden.");
      return res.respuesta;
    },
    hablarTexto: async (texto) => {
      if (enEscritorio) void mostrarTextoFlotanteEscritorio("Señas Vivas · Voz", texto, 4200);
      await hablar(texto);
    },
    notificar: (texto) => {
      avisar(texto);
      if (enEscritorio) void mostrarTextoFlotanteEscritorio("Señas Vivas", texto, 4200);
    },
    esperar: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
    horaActual: () => new Date().getHours(),
  };
}

async function evaluarCondicion(nodo: NodoFlujo, adaptador: AdaptadorFlujo): Promise<{ resultado: boolean; detalle: string }> {
  const cfg = nodo.config ?? {};
  const tipo = cfg.tipoCondicion ?? "hora_antes";

  if (tipo === "app_abierta") {
    const app = cfg.aplicacion?.trim() || cfg.nombreApp?.trim() || "";
    const abierta = app ? await adaptador.verificarAppAbierta(app, cfg.nombreApp) : false;
    return {
      resultado: abierta,
      detalle: `${cfg.nombreApp || app || "Aplicación"}: ${abierta ? "abierta (Sí)" : "cerrada (No)"}`,
    };
  }

  const hora = adaptador.horaActual();
  const limite = typeof cfg.hora === "number" ? cfg.hora : 12;
  if (tipo === "hora_despues") {
    const ok = hora >= limite;
    return { resultado: ok, detalle: `Hora ${hora}:00 >= ${limite}:00 → ${ok ? "Sí" : "No"}` };
  }
  const ok = hora < limite;
  return { resultado: ok, detalle: `Hora ${hora}:00 < ${limite}:00 → ${ok ? "Sí" : "No"}` };
}

interface ContextoFlujo {
  ultimaRespuestaApi: string;
  ultimaRespuestaMcp: string;
}

function interpolarVariables(texto: string, ctx: ContextoFlujo): string {
  if (!texto.includes("{{")) return texto;
  return texto
    .replace(/\{\{\s*api\s*\}\}/gi, ctx.ultimaRespuestaApi)
    .replace(/\{\{\s*mcp\s*\}\}/gi, ctx.ultimaRespuestaMcp || ctx.ultimaRespuestaApi);
}

async function ejecutarAccionDeNodo(nodo: NodoFlujo, adaptador: AdaptadorFlujo, ctx: ContextoFlujo): Promise<string> {
  const cfg = nodo.config ?? {};
  switch (nodo.plantilla) {
    case "gesto":
      return `Disparador: ${nodo.titulo}`;
    case "abrir-app": {
      const app = cfg.aplicacion?.trim() || (nodo.titulo !== "Sin configurar" ? nodo.titulo : "");
      if (!app) throw new Error("El nodo «Abrir aplicación» no tiene una aplicación elegida.");
      return adaptador.abrirApp(app, cfg.nombreApp ?? nodo.titulo, interpolarVariables(cfg.argumentos ?? "", ctx));
    }
    case "cerrar-app": {
      const app = cfg.aplicacion?.trim() || (nodo.titulo !== "Sin configurar" ? nodo.titulo : "");
      if (!app) throw new Error("El nodo «Cerrar aplicación» no tiene una aplicación elegida.");
      return adaptador.cerrarApp(app, cfg.nombreApp ?? nodo.titulo);
    }
    case "abrir-url": {
      const cruda = interpolarVariables(cfg.url?.trim() || (nodo.titulo !== "Sin configurar" ? nodo.titulo : ""), ctx);
      const url = normalizarUrl(cruda);
      if (!url) throw new Error("El nodo «Abrir URL» necesita una dirección válida (ej.: https://youtube.com).");
      return adaptador.abrirUrl(url, cfg.navegador ?? "chrome", cfg.ventanaNueva ?? true, cfg.incognito ?? false);
    }
    case "buscar-web": {
      const consulta = interpolarVariables(cfg.consulta ?? (nodo.titulo !== "Sin configurar" ? nodo.titulo : ""), ctx).trim();
      if (!consulta) throw new Error("El nodo «Buscar en la web» necesita un texto de búsqueda.");
      const url = `https://www.google.com/search?q=${encodeURIComponent(consulta)}`;
      return adaptador.abrirUrl(url, cfg.navegador ?? "chrome", cfg.ventanaNueva ?? true, false);
    }
    case "atajo-teclado": {
      const comb = (cfg.combinacion ?? (nodo.titulo !== "Sin configurar" ? nodo.titulo : "")).trim();
      if (!comb) throw new Error("El nodo «Atajo de teclado» necesita una combinación de teclas.");
      return adaptador.enviarTeclas(comb);
    }
    case "escribir": {
      const texto = interpolarVariables(cfg.texto ?? (nodo.titulo !== "Sin configurar" ? nodo.titulo : ""), ctx).trim();
      if (!texto) throw new Error("El nodo «Escribir texto» está vacío.");
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(texto).catch(() => undefined);
      }
      adaptador.notificar(`Texto listo: «${texto}»`);
      return `Texto: ${texto}`;
    }
    case "hablar": {
      const texto = interpolarVariables(cfg.texto ?? (nodo.titulo !== "Sin configurar" ? nodo.titulo : ""), ctx).trim();
      if (!texto) throw new Error("El nodo «Hablar texto» está vacío.");
      await adaptador.hablarTexto(texto);
      return `Hablado: ${texto}`;
    }
    case "notificacion": {
      const texto =
        interpolarVariables(cfg.texto ?? (nodo.titulo !== "Sin configurar" ? nodo.titulo : ""), ctx).trim() ||
        "Flujo ejecutado";
      adaptador.notificar(texto);
      return `Aviso: ${texto}`;
    }
    case "comando": {
      const cmd = interpolarVariables(cfg.comando ?? (nodo.titulo !== "Sin configurar" ? nodo.titulo : ""), ctx).trim();
      if (!cmd) throw new Error("El nodo «Comando» está vacío.");
      return adaptador.ejecutarComando(cmd);
    }
    case "peticion-api": {
      const urlCruda = interpolarVariables(cfg.url ?? "", ctx).trim();
      const url = normalizarUrl(urlCruda);
      if (!url) throw new Error("El nodo «Petición API» necesita una URL válida (http:// o https://).");
      const metodo = cfg.metodoApi ?? "GET";
      const cabeceras = parsearCabecerasApi(interpolarVariables(cfg.cabecerasApi ?? "", ctx));
      const cuerpo = interpolarVariables(cfg.cuerpoApi ?? "", ctx);
      const extraer = (cfg.extraerApi ?? "").trim();
      const res = await adaptador.peticionApi({ url, metodo, cabeceras, cuerpo, extraer });
      const contenido = (res.extraido || res.texto || "").trim();
      ctx.ultimaRespuestaApi = contenido;
      if (!res.ok) {
        const detalle = contenido || `HTTP ${res.estado}`;
        throw new Error(`API ${metodo} respondió ${res.estado || "sin conexión"}: ${detalle.slice(0, 140)}`);
      }
      if (cfg.mostrarRespuesta !== false) {
        adaptador.notificar(contenido ? contenido.slice(0, 220) : `API ${metodo} OK (${res.estado})`);
      }
      return contenido ? `API (${res.estado}): ${contenido.slice(0, 120)}` : `API ${metodo} OK (${res.estado})`;
    }
    case "herramienta-mcp": {
      const servidorId = (cfg.mcpServidorId ?? "").trim();
      const herramienta = (cfg.mcpHerramienta ?? "").trim();
      if (!servidorId || !herramienta) {
        throw new Error("El nodo «Herramienta MCP» necesita un servidor y una herramienta seleccionados.");
      }
      if (!adaptador.ejecutarMcp) {
        throw new Error("La ejecución MCP no está disponible en este entorno.");
      }
      const crudo = interpolarVariables(cfg.mcpArgumentos ?? "{}", ctx).trim();
      let args: Record<string, unknown> = {};
      if (crudo) {
        try {
          const parsed = JSON.parse(crudo) as unknown;
          if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
            args = parsed as Record<string, unknown>;
          }
        } catch {
          throw new Error("Los argumentos de «Herramienta MCP» deben ser un JSON válido.");
        }
      }
      const res = await adaptador.ejecutarMcp(servidorId, herramienta, args);
      const contenido = (res.texto || "").trim();
      ctx.ultimaRespuestaMcp = contenido;
      ctx.ultimaRespuestaApi = contenido;
      if (!res.ok) throw new Error(`MCP ${herramienta}: ${contenido.slice(0, 140)}`);
      if (cfg.mostrarRespuesta !== false) {
        adaptador.notificar(contenido ? contenido.slice(0, 220) : `MCP ${herramienta} completado`);
      }
      return `MCP ${herramienta}: ${contenido.slice(0, 120)}`;
    }
    case "agente-ia": {
      const objetivo = interpolarVariables(cfg.agenteObjetivo ?? "", ctx).trim();
      if (!objetivo) throw new Error("El nodo «Agente Skydive» necesita una instrucción.");
      if (!adaptador.ejecutarAgente) {
        throw new Error("El Agente IA no está disponible en este entorno.");
      }
      const respuesta = await adaptador.ejecutarAgente(objetivo, cfg.agenteModoSkydive ?? true);
      ctx.ultimaRespuestaApi = respuesta;
      ctx.ultimaRespuestaMcp = respuesta;
      if (cfg.mostrarRespuesta !== false) {
        adaptador.notificar(respuesta.slice(0, 220));
      }
      return `Agente: ${respuesta.slice(0, 120)}`;
    }
    case "esperar": {
      const seg = Math.max(0.1, Math.min(30, Number(cfg.segundos ?? 1)));
      await adaptador.esperar(Math.round(seg * 1000));
      return `Espera de ${seg} s`;
    }
    default:
      return nodo.titulo;
  }
}

export async function ejecutarFlujo(
  flujo: EstadoFlujo,
  adaptador: AdaptadorFlujo,
  alPaso?: (nodoId: string, detalle: string) => void,
): Promise<ResultadoEjecucionFlujo> {
  const inicio = flujo.nodos.find((n) => n.plantilla === "gesto") ?? flujo.nodos[0];
  if (!inicio) return { pasosEjecutados: 0, mensajes: [] };

  const porId = new Map(flujo.nodos.map((n) => [n.id, n]));
  const mensajes: string[] = [];
  const contexto: ContextoFlujo = { ultimaRespuestaApi: "", ultimaRespuestaMcp: "" };
  let pasosEjecutados = 0;

  const correrDesde = async (nodoId: string, pila: Set<string>): Promise<void> => {
    if (pasosEjecutados >= MAX_PASOS_EJECUCION) return;
    if (pila.has(nodoId)) return; // evita ciclos infinitos
    const nodo = porId.get(nodoId);
    if (!nodo) return;

    pila.add(nodoId);
    try {
      const salidas = flujo.conexiones.filter((c) => c.desde === nodo.id);

      if (nodo.plantilla === "condicion") {
        pasosEjecutados += 1;
        const { resultado, detalle } = await evaluarCondicion(nodo, adaptador);
        mensajes.push(detalle);
        alPaso?.(nodo.id, detalle);
        const etiquetaBuscada = resultado ? "Sí" : "No";
        const ramas = salidas.filter((c) => c.etiqueta === etiquetaBuscada);
        const elegidas = ramas.length > 0 ? ramas : resultado ? salidas.filter((c) => !c.etiqueta) : [];
        for (const c of elegidas) {
          await correrDesde(c.hacia, new Set(pila));
        }
        return;
      }

      if (nodo.plantilla === "repetir") {
        const veces = Math.max(1, Math.min(10, Math.round(Number(nodo.config?.veces ?? 2))));
        const pausaMs = Math.max(0, Math.min(5000, Math.round(Number(nodo.config?.pausaEntreMs ?? 300))));
        pasosEjecutados += 1;
        alPaso?.(nodo.id, `Repitiendo ${veces} veces`);
        mensajes.push(`Repetir ×${veces}`);
        for (let i = 0; i < veces; i += 1) {
          for (const c of salidas) {
            await correrDesde(c.hacia, new Set(pila));
          }
          if (i < veces - 1 && pausaMs > 0) {
            await adaptador.esperar(pausaMs);
          }
        }
        return;
      }

      pasosEjecutados += 1;
      alPaso?.(nodo.id, nodo.titulo);
      const res = await ejecutarAccionDeNodo(nodo, adaptador, contexto);
      if (nodo.plantilla !== "gesto") mensajes.push(res);

      for (const c of salidas) {
        await correrDesde(c.hacia, new Set(pila));
      }
    } finally {
      pila.delete(nodoId);
    }
  };

  await correrDesde(inicio.id, new Set());
  return { pasosEjecutados, mensajes };
}
