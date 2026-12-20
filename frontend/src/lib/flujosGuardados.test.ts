import { beforeEach, describe, expect, it } from "vitest";
import type { EstadoFlujo } from "../types";
import {
  eliminarFlujoGuardado,
  guardarBorradorFlujo,
  guardarFlujoGuardado,
  leerBorradorFlujo,
  limpiarBorradorFlujo,
  listarFlujosGuardados,
} from "./flujosGuardados";

const STORAGE = new Map<string, string>();

beforeEach(() => {
  STORAGE.clear();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (k: string) => STORAGE.get(k) ?? null,
        setItem: (k: string, v: string) => {
          STORAGE.set(k, v);
        },
        removeItem: (k: string) => {
          STORAGE.delete(k);
        },
      },
    },
  });
});

const FLUJO_EJEMPLO: EstadoFlujo = {
  nodos: [
    { id: "n1", plantilla: "gesto", tipo: "Disparador · gesto", titulo: "Sin asignar", x: 260, y: 40, config: {} },
    { id: "n2", plantilla: "hablar", tipo: "Hablar texto", titulo: "Hola", x: 260, y: 160, config: { texto: "Hola" } },
  ],
  conexiones: [{ desde: "n1", hacia: "n2" }],
};

describe("lib/flujosGuardados", () => {
  it("guarda, actualiza y elimina flujos reutilizables independientemente de los gestos", () => {
    const creado = guardarFlujoGuardado({ nombre: "Modo Estudio", flujo: FLUJO_EJEMPLO });
    expect(listarFlujosGuardados()).toHaveLength(1);
    expect(listarFlujosGuardados()[0]?.nombre).toBe("Modo Estudio");

    const editado = guardarFlujoGuardado({ id: creado.id, nombre: "Modo Estudio Pro", flujo: FLUJO_EJEMPLO });
    expect(editado.id).toBe(creado.id);
    expect(listarFlujosGuardados()).toHaveLength(1);
    expect(listarFlujosGuardados()[0]?.nombre).toBe("Modo Estudio Pro");

    eliminarFlujoGuardado(creado.id);
    expect(listarFlujosGuardados()).toHaveLength(0);
  });

  it("persiste y limpia el borrador en caché del editor", () => {
    expect(leerBorradorFlujo()).toBeNull();
    guardarBorradorFlujo({ flujoId: null, nombre: "Borrador", gestoId: "", flujo: FLUJO_EJEMPLO });
    expect(leerBorradorFlujo()?.nombre).toBe("Borrador");
    limpiarBorradorFlujo();
    expect(leerBorradorFlujo()).toBeNull();
  });
});
