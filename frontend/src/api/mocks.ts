// Persona 1 · Frontend · spec frontend-app
// Tarea 14. Ejemplos válidos según contracts/openapi.yaml.
// Solo se usan con VITE_MODO_DEMO=true. Por defecto la app no muestra datos inventados.
import type { Cuadro, Frase, Punto, ResultadoReconocer, Secuencia, Sena, SenaCreada } from "./types";

export const MODO_DEMO: boolean = import.meta.env.VITE_MODO_DEMO === "true";

const ID_SENA = "3f2b8c1e-5d4a-4e7b-9a10-2c6d8e4f1a01";
const FECHA = "2026-01-15T14:30:00Z";

function punto(i: number): Punto {
  return { x: 0.5 + i * 0.001, y: 0.5 + i * 0.001, z: 0, visibilidad: 1 };
}

function cuadro(t_ms: number): Cuadro {
  return {
    t_ms,
    pose: Array.from({ length: 33 }, (_, i) => punto(i)),
    mano_izquierda: null,
    mano_derecha: Array.from({ length: 21 }, (_, i) => punto(i)),
  };
}

const referencia: Secuencia = { cuadros: [cuadro(0), cuadro(100), cuadro(200)] };

const sena: Sena = {
  id: ID_SENA,
  glosa: "DOLOR",
  dominio: "cita_medica",
  estado: "validada",
  validaciones: 2,
  autor_id: "u_demo",
  creado: FECHA,
};

const senaCreada: SenaCreada = { ...sena, estado: "pendiente", validaciones: 0, advertencias: [] };

const reconocer: ResultadoReconocer = {
  estado: "reconocida",
  candidatos: [{ sena_id: ID_SENA, glosa: "DOLOR", confianza: 0.91 }],
  umbral: 0.75,
};

const frase: Frase = { frase: "Me duele.", origen: "respaldo" };

export const mocks = {
  reconocer,
  /** Caso de baja confianza: el sistema dice que no conoce la seña. */
  reconocerDesconocida: { estado: "desconocida", candidatos: [], umbral: 0.75 } satisfies ResultadoReconocer,
  senaCreada,
  senas: [sena],
  senaValidada: { ...sena, validaciones: 2, estado: "validada" } satisfies Sena,
  referencia,
  frase,
};
