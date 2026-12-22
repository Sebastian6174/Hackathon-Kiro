// Configuración global del motor de reconocimiento de voz a texto (STT) persistida en caché local del PC.
// Aplica a todo el sistema: Loto, atajos de voz offline y grabación de comandos de voz.

export type ProveedorSttId = "local" | "groq" | "deepgram" | "openai";

export type ProveedorSttConClave = Exclude<ProveedorSttId, "local">;

export interface ProveedorSttMeta {
  id: ProveedorSttId;
  nombre: string;
  detalle: string;
  descripcion: string;
  placeholder: string;
  enlace?: string;
  esNativo?: boolean;
}

export const PROVEEDORES_STT: readonly ProveedorSttMeta[] = [
  {
    id: "local",
    nombre: "Nativo del sistema (Moonshine / Vosk)",
    detalle: "Por defecto · 100 % local sin WiFi ni API key",
    descripcion:
      "Usa el modelo neuronal Moonshine local en tu PC (con respaldo Vosk). No requiere clave API ni internet.",
    placeholder: "No requiere clave API (motor nativo local activo)",
    esNativo: true,
  },
  {
    id: "groq",
    nombre: "Groq · Whisper Large v3 Turbo",
    detalle: "Gratis con cuota alta · ~250 ms · ES + EN",
    descripcion:
      "Muestra parciales locales al instante mientras hablas y refina la frase exacta con Whisper v3 Turbo en ~0.25 s.",
    placeholder: "gsk_…",
    enlace: "https://console.groq.com/keys",
  },
  {
    id: "deepgram",
    nombre: "Deepgram · Nova-3 Streaming",
    detalle: "Streaming real ES + EN · $200 USD gratis",
    descripcion:
      "Streaming directo por WebSocket palabra por palabra en español e inglés simultáneos con latencia mínima.",
    placeholder: "Token de API de Deepgram…",
    enlace: "https://console.deepgram.com",
  },
  {
    id: "openai",
    nombre: "OpenAI · Whisper / GPT-4o Transcribe",
    detalle: "Alta precisión bilingüe · parciales + frase exacta",
    descripcion:
      "Usa gpt-4o-mini-transcribe / Whisper-1 para máxima precisión en frases largas y términos técnicos.",
    placeholder: "sk-proj-…",
    enlace: "https://platform.openai.com/api-keys",
  },
];

export interface ConfigSttLocal {
  proveedor: ProveedorSttId;
  apiKeys: Partial<Record<ProveedorSttConClave, string>>;
}

const CLAVE_STT_CONFIG = "senas-vivas.stt-config.v1";
export const EVENTO_STT_CONFIG = "iris:stt-config-actualizada";

export const CONFIG_STT_DEFECTO: ConfigSttLocal = {
  proveedor: "local",
  apiKeys: {},
};

export function leerConfigStt(): ConfigSttLocal {
  try {
    const crudo = window.localStorage.getItem(CLAVE_STT_CONFIG);
    if (!crudo) return { ...CONFIG_STT_DEFECTO, apiKeys: {} };
    const p = JSON.parse(crudo) as Partial<ConfigSttLocal>;
    const proveedor: ProveedorSttId =
      p.proveedor === "local" ||
      p.proveedor === "groq" ||
      p.proveedor === "deepgram" ||
      p.proveedor === "openai"
        ? p.proveedor
        : "local";
    const apiKeys =
      typeof p.apiKeys === "object" && p.apiKeys !== null ? p.apiKeys : {};
    return { proveedor, apiKeys };
  } catch {
    return { ...CONFIG_STT_DEFECTO, apiKeys: {} };
  }
}

export function guardarConfigStt(cfg: ConfigSttLocal): void {
  try {
    // Seguridad (Fase 2 · OWASP A02): solo guarda el proveedor elegido en localStorage;
    // las API keys viven cifradas en la bóveda DPAPI del backend (/seguridad/claves).
    const sinClaves: ConfigSttLocal = { proveedor: cfg.proveedor, apiKeys: {} };
    window.localStorage.setItem(CLAVE_STT_CONFIG, JSON.stringify(sinClaves));
    window.dispatchEvent(new Event(EVENTO_STT_CONFIG));
  } catch {
    /* ignorar */
  }
}

export function notificarCambioStt(): void {
  try {
    window.dispatchEvent(new Event(EVENTO_STT_CONFIG));
  } catch {
    /* ignorar */
  }
}

/** Extrae posibles claves STT heredadas en localStorage para migrarlas a la bóveda DPAPI. */
export function extraerClavesHeredadasStt(): Partial<Record<ProveedorSttConClave, string>> {
  try {
    const crudo = window.localStorage.getItem(CLAVE_STT_CONFIG);
    if (!crudo) return {};
    const p = JSON.parse(crudo) as Partial<ConfigSttLocal>;
    if (!p.apiKeys || typeof p.apiKeys !== "object") return {};
    const encontradas: Partial<Record<ProveedorSttConClave, string>> = {};
    for (const [k, v] of Object.entries(p.apiKeys)) {
      if (typeof v === "string" && v.trim()) {
        encontradas[k as ProveedorSttConClave] = v.trim();
      }
    }
    return encontradas;
  } catch {
    return {};
  }
}

/** Devuelve el proveedor activo para /voz/escuchar (el backend resuelve la clave cifrada desde DPAPI). */
export function obtenerCredencialSttActiva(): {
  proveedor: ProveedorSttId;
  apiKey: string;
} {
  const cfg = leerConfigStt();
  if (cfg.proveedor === "local") {
    return { proveedor: "local", apiKey: "" };
  }
  return {
    proveedor: cfg.proveedor,
    apiKey: (cfg.apiKeys[cfg.proveedor] ?? "").trim(),
  };
}
