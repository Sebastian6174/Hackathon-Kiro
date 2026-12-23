// Configuración local persistente del Agente IA Multi-Modelo (Skydive + MCP).
import type { ModeloAgenteOpcion, ProveedorAgenteId } from "../api/client";

export interface ConfigAgenteLocal {
  proveedor: ProveedorAgenteId;
  modelo: string;
  apiKeys: Partial<Record<ProveedorAgenteId, string>>;
  ollamaUrl: string;
  modoSkydive: boolean;
  lecturaVoz: boolean;
  atajoTecla: string;
  usarMcp: boolean;
  confirmarAcciones: boolean;
  confirmarConfigurada?: boolean;
  hablarRespuesta: boolean;
  iniciarLotoSiempre: boolean;
  mostrarBarraFlotante: boolean;
  barraFlotanteMinimizada: boolean;
  antiBucle: boolean;
  maxPasos: number;
}

const CLAVE_CONFIG = "senas-vivas.agente-skydive.v1";

/** Respaldo instantáneo en frontend mientras responde el backend; coincide con backend/agente/llm_proveedores.py. */
export const CATALOGO_MODELOS_RESPALDO: Record<ProveedorAgenteId, ModeloAgenteOpcion[]> = {
  gemini: [
    { id: "gemini-4-hydrogen", etiqueta: "Gemini 4 Hydrogen", nota: "Rápido y eficiente · recomendado" },
    { id: "gemini-4-neon", etiqueta: "Gemini 4 Neon", nota: "Frontera rápido para agentes" },
    { id: "gemini-4-argon", etiqueta: "Gemini 4 Argon", nota: "Razonamiento eficiente" },
    { id: "gemini-4-carbon", etiqueta: "Gemini 4 Carbon", nota: "Máximo razonamiento y código" },
    { id: "gemini-3.8-flash", etiqueta: "Gemini 3.8 Flash", nota: "Estable para flujos agénticos" },
    { id: "gemini-3.6-flash", etiqueta: "Gemini 3.6 Flash", nota: "Estable multimodal" },
    { id: "gemini-3.5-flash-lite", etiqueta: "Gemini 3.5 Flash-Lite", nota: "Ultrarrápido y económico" },
  ],
  claude: [
    { id: "claude-sonnet-5-6", etiqueta: "Claude Sonnet 5.6", nota: "Equilibrio velocidad/inteligencia · recomendado" },
    { id: "claude-opus-5-6", etiqueta: "Claude Opus 5.6", nota: "Agentes complejos y código avanzado" },
    { id: "claude-haiku-5-5", etiqueta: "Claude Haiku 5.5", nota: "El más rápido y económico" },
    { id: "claude-fable-5-2", etiqueta: "Claude Fable 5.2", nota: "Razonamiento profundo de largo alcance" },
  ],
  openai: [
    { id: "gpt-6.2-sol", etiqueta: "GPT-6.2 Sol", nota: "Equilibrio producción y agentes · recomendado" },
    { id: "gpt-6.3-astra", etiqueta: "GPT-6.3 Astra", nota: "Tope de gama multimodal y razonamiento" },
    { id: "gpt-6.1-terra", etiqueta: "GPT-6.1 Terra", nota: "Especializado en Computer Use" },
    { id: "gpt-6.1-sol", etiqueta: "GPT-6.1 Sol", nota: "Alta eficiencia y menor costo" },
    { id: "gpt-6-luna", etiqueta: "GPT-6 Luna", nota: "Ultrarrápido y económico" },
  ],
  openrouter: [
    { id: "google/gemini-4-neon", etiqueta: "Gemini 4 Neon", nota: "Google · frontera rápido" },
    { id: "google/gemini-3.8-flash", etiqueta: "Gemini 3.8 Flash", nota: "Google · estable para agentes" },
    { id: "anthropic/claude-sonnet-5.6", etiqueta: "Claude Sonnet 5.6", nota: "Anthropic · equilibrado" },
    { id: "anthropic/claude-opus-5.6", etiqueta: "Claude Opus 5.6", nota: "Anthropic · agentes complejos" },
    { id: "openai/gpt-6.3-astra", etiqueta: "GPT-6.3 Astra", nota: "OpenAI · tope de gama" },
    { id: "openai/gpt-6-luna", etiqueta: "GPT-6 Luna", nota: "OpenAI · rápido y económico" },
    { id: "qwen/qwen4-max", etiqueta: "Qwen 4 Max", nota: "Alibaba · razonamiento y visión" },
    { id: "qwen/qwen3.8-flash-next", etiqueta: "Qwen 3.8 Flash Next", nota: "Alibaba · rápido" },
  ],
  ollama: [
    { id: "gemma4:e4b", etiqueta: "Gemma 4 E4B", nota: "Ligero, rápido, visión + herramientas · 4-8 GB VRAM" },
    { id: "qwen2.5vl:3b", etiqueta: "Qwen 2.5 VL 3B", nota: "Muy liviano para ver pantalla rápido · 4 GB VRAM" },
    { id: "qwen2.5vl:7b", etiqueta: "Qwen 2.5 VL 7B", nota: "Buen OCR y lectura de pantalla · 6-8 GB VRAM" },
    { id: "qwen3:4b", etiqueta: "Qwen 3 4B", nota: "Ultrarrápido para comandos y MCP (sin visión)" },
    { id: "qwen3:8b", etiqueta: "Qwen 3 8B", nota: "Rápido en español y herramientas (sin visión)" },
    { id: "gemma4:12b", etiqueta: "Gemma 4 12B", nota: "Visión + herramientas · 12 GB VRAM" },
    { id: "qwen3.5:9b", etiqueta: "Qwen 3.5 9B", nota: "OCR y tool calling local · 10-12 GB VRAM" },
  ],
};

// Migra automáticamente modelos antiguos/deprecados que pudieran haber quedado guardados en caché local.
const MIGRACION_MODELOS_OBSOLETOS: Record<string, string> = {
  "gemini-2.5-flash": "gemini-4-hydrogen",
  "gemini-2.5-pro": "gemini-4-neon",
  "gemini-2.0-flash": "gemini-3.5-flash-lite",
  "claude-sonnet-4-20250514": "claude-sonnet-5-6",
  "claude-3-7-sonnet-latest": "claude-sonnet-5-6",
  "claude-3-5-haiku-latest": "claude-haiku-5-5",
  "gpt-4o-mini": "gpt-6.2-sol",
  "gpt-4o": "gpt-6.3-astra",
  "gpt-4.1-mini": "gpt-6-luna",
  "gpt-4.1": "gpt-6.2-sol",
  "google/gemini-2.5-flash": "google/gemini-4-neon",
  "anthropic/claude-sonnet-4": "anthropic/claude-sonnet-5.6",
  "openai/gpt-4o-mini": "openai/gpt-6-luna",
  "qwen2.5-vl": "gemma4:12b",
};

export const CONFIG_AGENTE_DEFECTO: ConfigAgenteLocal = {
  proveedor: "gemini",
  modelo: "gemini-4-hydrogen",
  apiKeys: {},
  ollamaUrl: "http://127.0.0.1:11434",
  modoSkydive: true,
  lecturaVoz: true,
  atajoTecla: "Ctrl + Alt + P",
  usarMcp: true,
  confirmarAcciones: false,
  confirmarConfigurada: false,
  hablarRespuesta: true,
  iniciarLotoSiempre: false,
  mostrarBarraFlotante: true,
  barraFlotanteMinimizada: false,
  antiBucle: true,
  maxPasos: 8,
};

export function leerConfigAgente(): ConfigAgenteLocal {
  try {
    const crudo = window.localStorage.getItem(CLAVE_CONFIG);
    if (!crudo) return { ...CONFIG_AGENTE_DEFECTO, apiKeys: {} };
    const p = JSON.parse(crudo) as Partial<ConfigAgenteLocal>;
    return {
      proveedor:
        p.proveedor === "gemini" ||
        p.proveedor === "claude" ||
        p.proveedor === "openai" ||
        p.proveedor === "openrouter" ||
        p.proveedor === "ollama"
          ? p.proveedor
          : CONFIG_AGENTE_DEFECTO.proveedor,
      modelo:
        typeof p.modelo === "string" && p.modelo.trim()
          ? (MIGRACION_MODELOS_OBSOLETOS[p.modelo.trim()] ?? p.modelo.trim())
          : CONFIG_AGENTE_DEFECTO.modelo,
      apiKeys: typeof p.apiKeys === "object" && p.apiKeys !== null ? p.apiKeys : {},
      ollamaUrl: typeof p.ollamaUrl === "string" && p.ollamaUrl.trim() ? p.ollamaUrl : CONFIG_AGENTE_DEFECTO.ollamaUrl,
      modoSkydive: typeof p.modoSkydive === "boolean" ? p.modoSkydive : true,
      lecturaVoz: typeof p.lecturaVoz === "boolean" ? p.lecturaVoz : true,
      atajoTecla: typeof p.atajoTecla === "string" && p.atajoTecla.trim() ? p.atajoTecla.trim() : CONFIG_AGENTE_DEFECTO.atajoTecla,
      usarMcp: typeof p.usarMcp === "boolean" ? p.usarMcp : true,
      confirmarAcciones:
        p.confirmarConfigurada === true && typeof p.confirmarAcciones === "boolean"
          ? p.confirmarAcciones
          : false,
      confirmarConfigurada: p.confirmarConfigurada === true,
      hablarRespuesta: typeof p.hablarRespuesta === "boolean" ? p.hablarRespuesta : true,
      iniciarLotoSiempre: typeof p.iniciarLotoSiempre === "boolean" ? p.iniciarLotoSiempre : false,
      mostrarBarraFlotante: typeof p.mostrarBarraFlotante === "boolean" ? p.mostrarBarraFlotante : true,
      barraFlotanteMinimizada: typeof p.barraFlotanteMinimizada === "boolean" ? p.barraFlotanteMinimizada : false,
      antiBucle: typeof p.antiBucle === "boolean" ? p.antiBucle : true,
      maxPasos: typeof p.maxPasos === "number" ? Math.max(1, Math.min(30, p.maxPasos)) : 8,
    };
  } catch {
    return { ...CONFIG_AGENTE_DEFECTO, apiKeys: {} };
  }
}

export function guardarConfigAgente(cfg: ConfigAgenteLocal): void {
  try {
    // Seguridad (Fase 2 · OWASP A02): nunca persistir API keys en texto plano en localStorage;
    // las claves viven cifradas en la bóveda DPAPI del backend (/seguridad/claves).
    const sinClaves: ConfigAgenteLocal = { ...cfg, apiKeys: {} };
    window.localStorage.setItem(CLAVE_CONFIG, JSON.stringify(sinClaves));
  } catch {
    /* ignorar */
  }
}

/** Extrae posibles API keys legadas en texto plano de localStorage para migrarlas a DPAPI y limpiarlas. */
export function extraerClavesHeredadasAgente(): Partial<Record<ProveedorAgenteId, string>> {
  try {
    const crudo = window.localStorage.getItem(CLAVE_CONFIG);
    if (!crudo) return {};
    const p = JSON.parse(crudo) as Partial<ConfigAgenteLocal>;
    if (!p.apiKeys || typeof p.apiKeys !== "object") return {};
    const encontradas: Partial<Record<ProveedorAgenteId, string>> = {};
    for (const [k, v] of Object.entries(p.apiKeys)) {
      if (typeof v === "string" && v.trim()) {
        encontradas[k as ProveedorAgenteId] = v.trim();
      }
    }
    return encontradas;
  } catch {
    return {};
  }
}
