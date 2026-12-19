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

export type OrigenFrase = "bedrock" | "cache" | "respaldo";

export interface Frase {
  frase: string;
  origen: OrigenFrase;
}

// ───────────── POST /voz ─────────────
export interface PeticionVoz {
  /** De 1 a 300 caracteres */
  texto: string;
}
