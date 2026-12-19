// Tarea 15 · spec frontend-app · flujo de ejecución de una acción del playground: confirmación de 2 s con «Cancelar»,
// resultado por tipo (texto, url, webhook, pipeline) y recarga del historial.
import { useCallback, useEffect, useRef, useState } from "react";
import { ejecutarAccion } from "../api/client";
import type { ResultadoAccion, ResultadoEjecucion } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { mensajePlayground } from "../lib/playground";
import { hablar } from "../speech/speak";

export const SEGUNDOS_CONFIRMACION = 2;

export interface GestoEjecutable {
  id: string;
  nombre: string;
  accionId: string;
}

export interface ResultadoVisible {
  gestoNombre: string;
  estado: ResultadoEjecucion["estado"];
  mensaje: string;
  resultado: ResultadoAccion | null;
}

export interface Ejecucion {
  porConfirmar: { gesto: GestoEjecutable; mensaje: string } | null;
  segundos: number;
  ocupado: boolean;
  resultado: ResultadoVisible | null;
  ejecutar: (gesto: GestoEjecutable) => Promise<void>;
  cancelar: () => void;
  cerrarResultado: () => void;
}

function pasosDe(r: ResultadoAccion): ResultadoAccion[] {
  return r.tipo === "pipeline" ? r.pasos : [r];
}

/** Efectos de cara al usuario: abre las URL y lee en voz alta los textos en modo voz. */
function aplicarEfectos(r: ResultadoAccion): void {
  for (const paso of pasosDe(r)) {
    if (paso.tipo === "url") window.open(paso.url, "_blank", "noopener,noreferrer");
    if (paso.tipo === "texto" && paso.modo === "voz") void hablar(paso.texto);
  }
}

export function useEjecucion(alTerminar: () => void, avisar: (texto: string) => void): Ejecucion {
  const [porConfirmar, setPorConfirmar] = useState<{ gesto: GestoEjecutable; mensaje: string } | null>(null);
  const [segundos, setSegundos] = useState(SEGUNDOS_CONFIRMACION);
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<ResultadoVisible | null>(null);
  const enCurso = useRef(false);
  const terminado = useRef(alTerminar);
  terminado.current = alTerminar;
  const pendiente = useRef(false);
  pendiente.current = porConfirmar !== null;

  const mostrar = useCallback(
    (gesto: GestoEjecutable, r: ResultadoEjecucion) => {
      setResultado({ gestoNombre: gesto.nombre, estado: r.estado, mensaje: r.mensaje, resultado: r.resultado });
      if (r.estado === "ejecutada" && r.resultado) aplicarEfectos(r.resultado);
      else avisar(r.mensaje);
    },
    [avisar],
  );

  const ejecutar = useCallback(
    async (gesto: GestoEjecutable) => {
      if (enCurso.current || pendiente.current) return;
      enCurso.current = true;
      setOcupado(true);
      try {
        const r = await ejecutarAccion(gesto.accionId, { gesto_id: gesto.id }, usuarioActual());
        if (r.estado === "requiere_confirmacion") {
          setSegundos(SEGUNDOS_CONFIRMACION);
          setPorConfirmar({ gesto, mensaje: r.mensaje });
        } else {
          mostrar(gesto, r);
          terminado.current();
        }
      } catch (e) {
        avisar(mensajePlayground(e, "No se pudo ejecutar la acción."));
      } finally {
        enCurso.current = false;
        setOcupado(false);
      }
    },
    [avisar, mostrar],
  );

  // Cuenta regresiva de 2 s; al llegar a 0 se repite con confirmado = true.
  useEffect(() => {
    if (!porConfirmar) return;
    const { gesto } = porConfirmar;
    if (segundos <= 0) {
      setPorConfirmar(null);
      enCurso.current = true;
      setOcupado(true);
      ejecutarAccion(gesto.accionId, { confirmado: true, gesto_id: gesto.id }, usuarioActual())
        .then((r) => mostrar(gesto, r))
        .catch((e: unknown) => avisar(mensajePlayground(e, "No se pudo ejecutar la acción.")))
        .finally(() => {
          enCurso.current = false;
          setOcupado(false);
          terminado.current();
        });
      return;
    }
    const t = window.setTimeout(() => setSegundos((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [porConfirmar, segundos, mostrar, avisar]);

  const cancelar = useCallback(() => {
    if (!porConfirmar) return;
    const { gesto } = porConfirmar;
    setPorConfirmar(null);
    ejecutarAccion(gesto.accionId, { cancelado: true, gesto_id: gesto.id }, usuarioActual())
      .then(() => {
        avisar("Acción cancelada.");
        terminado.current();
      })
      .catch((e: unknown) => avisar(mensajePlayground(e, "No se pudo registrar la cancelación.")))
      .finally(() => {
        enCurso.current = false;
        setOcupado(false);
      });
  }, [porConfirmar, avisar]);

  const cerrarResultado = useCallback(() => setResultado(null), []);

  return { porConfirmar, segundos, ocupado, resultado, ejecutar, cancelar, cerrarResultado };
}
