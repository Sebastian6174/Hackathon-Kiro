// Tarea 15 · spec frontend-app · pruebas de la lógica que conecta las pantallas con el backend.
import { describe, expect, it } from "vitest";
import { ErrorApi } from "../api/client";
import type { Sena } from "../api/types";
import type { Mosaico } from "../types";
import {
  agregarGlosa,
  combinarMosaicos,
  dominioDeCategoria,
  esFalloDeConexion,
  etiquetaDeDominio,
  glosaValida,
  GLOSAS_MAXIMAS,
  mejorCandidato,
  mensajeDeError,
  normalizarGlosa,
  senaAMosaico,
} from "./senas";

const CATEGORIAS = ["Cita médica", "Saludos", "Números", "Colores", "Familia"];

const sena = (extra: Partial<Sena> = {}): Sena => ({
  id: "3f6c1a52-8a1e-4a4b-9a57-1b2c3d4e5f60",
  glosa: "DOLOR",
  dominio: "cita_medica",
  estado: "validada",
  validaciones: 2,
  autor_id: "u1",
  creado: "2026-12-19T15:00:00Z",
  ...extra,
});

describe("dominioDeCategoria", () => {
  it("mapea cada categoría a snake_case sin tildes", () => {
    expect(CATEGORIAS.map(dominioDeCategoria)).toEqual(["cita_medica", "saludos", "numeros", "colores", "familia"]);
  });
});

describe("etiquetaDeDominio", () => {
  it("devuelve la categoría con tildes y, si no existe, un texto legible", () => {
    expect(etiquetaDeDominio("cita_medica", CATEGORIAS)).toBe("Cita médica");
    expect(etiquetaDeDominio("oficina_publica", CATEGORIAS)).toBe("Oficina publica");
  });
});

describe("glosas", () => {
  it("normaliza a mayúsculas con guion bajo y valida el patrón del contrato", () => {
    expect(normalizarGlosa("  buenos días ")).toBe("BUENOS_DÍAS");
    expect(glosaValida("BUENOS_DÍAS")).toBe(true);
    expect(glosaValida("")).toBe(false);
    expect(glosaValida("HOLA!")).toBe(false);
    expect(glosaValida("A".repeat(41))).toBe(false);
  });

  it("agrega glosas hasta el máximo del contrato sin mutar la lista", () => {
    const base = ["YO"];
    expect(agregarGlosa(base, "DOLOR")).toEqual(["YO", "DOLOR"]);
    expect(base).toEqual(["YO"]);
    const llena = Array.from({ length: GLOSAS_MAXIMAS }, () => "YO");
    expect(agregarGlosa(llena, "DOLOR")).toHaveLength(GLOSAS_MAXIMAS);
  });
});

describe("mejorCandidato", () => {
  const candidatos = [
    { glosa: "CABEZA", confianza: 0.72 },
    { glosa: "DOLOR", confianza: 0.91 },
  ];
  it("elige el de mayor confianza solo si fue reconocida", () => {
    expect(mejorCandidato("reconocida", candidatos)?.glosa).toBe("DOLOR");
    expect(mejorCandidato("desconocida", [])).toBeNull();
    expect(mejorCandidato("reconocida", [])).toBeNull();
  });
});

describe("mensajeDeError", () => {
  it("traduce los códigos conocidos", () => {
    expect(mensajeDeError(new ErrorApi("secuencia_corta", "x", 422))).toBe("La seña fue muy corta, repítela.");
    expect(mensajeDeError(new ErrorApi("autovalidacion", "x", 403))).toContain("tu propia seña");
    expect(mensajeDeError(new ErrorApi("validacion_repetida", "x", 409))).toBe("Ya validaste esta seña.");
  });
  it("usa el mensaje del servidor si el código no se conoce y uno genérico si no es ErrorApi", () => {
    expect(mensajeDeError(new ErrorApi("otro", "Mensaje del servidor", 500))).toBe("Mensaje del servidor");
    expect(mensajeDeError(new TypeError("boom"))).toBe("Algo salió mal. Inténtalo de nuevo.");
  });
  it("detecta el backend caído", () => {
    expect(esFalloDeConexion(new ErrorApi("sin_conexion", "x"))).toBe(true);
    expect(esFalloDeConexion(new ErrorApi("almacen_no_disponible", "x", 503))).toBe(true);
    expect(esFalloDeConexion(new ErrorApi("secuencia_corta", "x", 422))).toBe(false);
  });
});

describe("mosaicos de la Biblioteca con datos reales", () => {
  it("convierte una seña validada y una pendiente", () => {
    expect(senaAMosaico(sena(), CATEGORIAS)).toMatchObject({ glosa: "DOLOR", estado: "validada", subtitulo: "Cita médica", tipo: "sena" });
    const pendiente = senaAMosaico(sena({ estado: "pendiente", validaciones: 1 }), CATEGORIAS);
    expect(pendiente.estado).toBe("pendiente");
    expect(pendiente.validaciones).toBe(1);
    expect(pendiente.subtitulo).toBe("Cita médica · 1 de 2 validaciones");
  });

  it("pone las señas reales primero y descarta cualquier seña que venga en la lista local", () => {
    const atajo: Mosaico = { id: "a1", glosa: "PALMA", subtitulo: "abrir", tipo: "atajo", estado: "validada" };
    const falsa: Mosaico = { id: "s9", glosa: "FALSA", subtitulo: "", tipo: "sena", estado: "validada" };
    const r = combinarMosaicos([sena()], [atajo, falsa], CATEGORIAS);
    expect(r.map((m) => m.glosa)).toEqual(["DOLOR", "PALMA"]);
  });
});
