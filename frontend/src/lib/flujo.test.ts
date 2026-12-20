// Tarea 8 · spec frontend-app · pruebas de la lógica de los editores de flujo.
import { describe, expect, it } from "vitest";
import { FLUJO_INICIAL, PASOS_INICIALES, PLANTILLAS_NODO, PLANTILLAS_PASO } from "../data/mock";
import {
  agregarNodo,
  agregarPaso,
  ALTO_NODO,
  ANCHO_NODO,
  conectarNodos,
  desconectarNodos,
  dimensionesLienzo,
  eliminarNodo,
  moverNodo,
  posicionEnLienzo,
  quitarPaso,
  rutaConexion,
  superaUmbralArrastre,
} from "./flujo";

const plantillaEsperar = PLANTILLAS_NODO.find((p) => p.id === "esperar")!;

describe("pasos", () => {
  it("agrega un paso al final con los textos por defecto", () => {
    const esperar = PLANTILLAS_PASO.find((p) => p.tipo === "esperar")!;
    const resultado = agregarPaso(PASOS_INICIALES, esperar, "nuevo");
    expect(resultado).toHaveLength(5);
    expect(resultado[4]).toMatchObject({ id: "nuevo", tipo: "esperar", titulo: "1 segundo" });
  });

  it("quita un paso por id sin tocar los demás", () => {
    expect(quitarPaso(PASOS_INICIALES, "p2").map((p) => p.id)).toEqual(["p1", "p3", "p4"]);
  });
});

describe("nodos", () => {
  it("agrega el nodo debajo del más bajo y lo conecta con el origen", () => {
    const resultado = agregarNodo(FLUJO_INICIAL, plantillaEsperar, "n7", { desdeId: "n6" });
    const nuevo = resultado.nodos.find((n) => n.id === "n7")!;
    expect(nuevo.y).toBe(452 + 96);
    expect(resultado.conexiones).toContainEqual({ desde: "n6", hacia: "n7" });
  });

  it("ignora un origen que no existe", () => {
    const resultado = agregarNodo(FLUJO_INICIAL, plantillaEsperar, "n7", { desdeId: "no-existe" });
    expect(resultado.conexiones).toHaveLength(FLUJO_INICIAL.conexiones.length);
  });

  it("respeta la posición pedida y no admite coordenadas negativas", () => {
    const resultado = agregarNodo(FLUJO_INICIAL, plantillaEsperar, "n7", { posicion: { x: -10, y: 80.6 } });
    expect(resultado.nodos.at(-1)).toMatchObject({ x: 0, y: 81 });
  });

  it("mueve un nodo", () => {
    const resultado = moverNodo(FLUJO_INICIAL, "n2", 50, 60);
    expect(resultado.nodos.find((n) => n.id === "n2")).toMatchObject({ x: 50, y: 60 });
  });

  it("elimina el nodo y sus conexiones", () => {
    const resultado = eliminarNodo(FLUJO_INICIAL, "n4");
    expect(resultado.nodos.some((n) => n.id === "n4")).toBe(false);
    expect(resultado.conexiones.some((c) => c.desde === "n4" || c.hacia === "n4")).toBe(false);
    expect(resultado.conexiones).toHaveLength(2);
  });

  it("calcula una curva entre el puerto inferior y el superior", () => {
    const [a, b] = FLUJO_INICIAL.nodos;
    const ruta = rutaConexion(a!, b!);
    expect(ruta.d.startsWith("M 274 96")).toBe(true);
    expect(ruta.medio).toEqual({ x: 274, y: 116 });
  });

  it("conecta y desconecta nodos desacoplados respetando reglas de disparador y ramas", () => {
    const suelto = agregarNodo(FLUJO_INICIAL, plantillaEsperar, "n7", { posicion: { x: 400, y: 300 } });
    // No permite conectar hacia el disparador Gesto (n1) ni consigo mismo.
    expect(conectarNodos(suelto, "n7", "n1").conexiones).toHaveLength(FLUJO_INICIAL.conexiones.length);
    expect(conectarNodos(suelto, "n7", "n7").conexiones).toHaveLength(FLUJO_INICIAL.conexiones.length);

    // Conectar n6 -> n7 agrega la conexión; desconectar la elimina.
    const unido = conectarNodos(suelto, "n6", "n7");
    expect(unido.conexiones).toContainEqual({ desde: "n6", hacia: "n7" });
    const separado = desconectarNodos(unido, "n6", "n7");
    expect(separado.conexiones).not.toContainEqual({ desde: "n6", hacia: "n7" });

    // Reemplazar la rama No de la condición n4 mantiene una sola rama No.
    const reCableado = conectarNodos(suelto, "n4", "n7", "No");
    const ramasNo = reCableado.conexiones.filter((c) => c.desde === "n4" && c.etiqueta === "No");
    expect(ramasNo).toEqual([{ desde: "n4", hacia: "n7", etiqueta: "No" }]);
  });
});

describe("lienzo y arrastre", () => {
  it("el umbral es de 5 px", () => {
    expect(superaUmbralArrastre(0, 0, 3, 3)).toBe(false);
    expect(superaUmbralArrastre(0, 0, 5, 0)).toBe(true);
  });
  it("las dimensiones cubren el área visible o los nodos", () => {
    expect(dimensionesLienzo([], { ancho: 1000, alto: 600 }, 2)).toEqual({ ancho: 500, alto: 300 });
    const lejos = dimensionesLienzo([{ id: "a", plantilla: "x", tipo: "", titulo: "", x: 2000, y: 0 }], { ancho: 800, alto: 600 }, 1);
    expect(lejos.ancho).toBeGreaterThan(2000 + ANCHO_NODO);
    expect(lejos.alto).toBe(600);
  });
  it("la posición considera scroll y zoom", () => {
    const p = posicionEnLienzo(300, 200, { left: 100, top: 100 }, { x: 50, y: 0 }, 2);
    expect(p).toEqual({ x: 125 - ANCHO_NODO / 2, y: 50 - ALTO_NODO / 2 });
  });
});
