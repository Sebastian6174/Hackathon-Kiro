// Persona 1 · Frontend · spec frontend-app
// Tarea 14. Tipos espejo de contracts/openapi.yaml (lsc-core), con los mismos nombres de campo.

// ───────────── Comunes ─────────────
export interface Punto {
  x: number;
  y: number;
  z: number;
  /** 0 a 1 */
  visibilidad?: number;
}

export interface Cuadro {
  t_ms: number;
  /** 33 puntos o null */
  pose: Punto[] | null;
  /** 21 puntos o null */
  mano_izquierda: Punto[] | null;
  /** 21 puntos o null */
  mano_derecha: Punto[] | null;
}

/** Entre 1 y 300 cuadros. */
export interface Secuencia {
  cuadros: Cuadro[];
}

export interface Error {
  codigo: string;
  mensaje: string;
}

// ───────────── POST /reconocer ─────────────
export interface Candidato {
  sena_id: string;
  glosa: string;
  /** 0 a 1 */
  confianza: number;
}

export type EstadoReconocimiento = "reconocida" | "desconocida";

export interface ResultadoReconocer {
  estado: EstadoReconocimiento;
  /** Máximo 3 */
  candidatos: Candidato[];
  umbral: number;
}

// ───────────── /senas ─────────────
export type EstadoSena = "pendiente" | "validada";

export interface SenaNueva {
  /** Se normaliza a mayúsculas en el backend; patrón ^[A-ZÁÉÍÓÚÜÑ0-9_-]{1,40}$ */
  glosa: string;
  /** Por defecto "cita_medica" */
  dominio?: string;
  /** De 5 a 10 grabaciones */
  grabaciones: Secuencia[];
}

export interface Sena {
  id: string;
  glosa: string;
  dominio: string;
  estado: EstadoSena;
  validaciones: number;
  autor_id: string;
  /** Fecha ISO 8601 */
  creado: string;
}

export interface SenaCreada extends Sena {
  advertencias: string[];
}

export interface FiltroSenas {
  estado?: EstadoSena;
  dominio?: string;
}

// ───────────── POST /frase ─────────────
export interface PeticionFrase {
  /** De 1 a 20 glosas */
  glosas: string[];
}

export type OrigenFrase = "openrouter" | "cache" | "respaldo";

export interface Frase {
  frase: string;
  origen: OrigenFrase;
}

// ───────────── POST /voz ─────────────
export interface PeticionVoz {
  /** De 1 a 300 caracteres */
  texto: string;
}

// ───────────── Playground (gestos y acciones) ─────────────
export interface AccionTexto {
  tipo: "texto";
  /** De 1 a 500 caracteres */
  texto: string;
  modo: "pantalla_grande" | "voz";
}
export interface AccionUrl {
  tipo: "url";
  /** Solo https:// */
  url: string;
}
export interface AccionWebhook {
  tipo: "webhook";
  url: string;
  metodo?: "POST" | "GET";
  cuerpo?: Record<string, string> | null;
}
/** Un paso de pipeline no puede ser otro pipeline. */
export type PasoPipeline = AccionTexto | AccionUrl | AccionWebhook;
export interface AccionPipeline {
  tipo: "pipeline";
  nombre?: string | null;
  /** De 1 a 5 pasos */
  pasos: PasoPipeline[];
}
export type Accion = AccionTexto | AccionUrl | AccionWebhook | AccionPipeline;
export type TipoAccionContrato = Accion["tipo"];
export interface AccionGuardada {
  id: string;
  accion: Accion;
  /** true si ya se confirmó una vez (webhook y pipeline) */
  confirmada: boolean;
}
export interface GestoNuevo {
  /** De 1 a 40 caracteres */
  nombre: string;
  /** De 5 a 10 grabaciones */
  grabaciones: Secuencia[];
}
export interface Gesto {
  id: string;
  nombre: string;
  accion: AccionGuardada | null;
  creado: string;
}
export interface ResultadoGesto {
  estado: "coincidencia" | "sin_coincidencia";
  /** Confianza mínima (0,85) */
  umbral: number;
  gesto?: { id: string; nombre: string; confianza: number };
  accion?: AccionGuardada | null;
}
export interface PeticionEjecucion {
  confirmado?: boolean;
  cancelado?: boolean;
  gesto_id?: string;
}
export type EstadoEjecucion = "ejecutada" | "requiere_confirmacion" | "fallida" | "cancelada";
export interface ResultadoTexto {
  tipo: "texto";
  texto: string;
  modo: "pantalla_grande" | "voz";
}
export interface ResultadoUrl {
  tipo: "url";
  url: string;
}
export interface ResultadoWebhook {
  tipo: "webhook";
  ok: boolean;
  codigo_http?: number | null;
}
export interface ResultadoPipeline {
  tipo: "pipeline";
  pasos: (ResultadoTexto | ResultadoUrl | ResultadoWebhook)[];
}
export type ResultadoAccion = ResultadoTexto | ResultadoUrl | ResultadoWebhook | ResultadoPipeline;
export interface ResultadoEjecucion {
  estado: EstadoEjecucion;
  tipo: TipoAccionContrato;
  mensaje: string;
  /** null cuando estado = requiere_confirmacion */
  historial_id: string | null;
  resultado: ResultadoAccion | null;
}
export interface RegistroHistorial {
  id: string;
  fecha: string;
  accion_id: string;
  gesto_id: string | null;
  gesto_nombre: string | null;
  tipo: TipoAccionContrato;
  estado: "ejecutada" | "fallida" | "cancelada";
  detalle: string;
}
