// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Hook que une la cámara compartida, MediaPipe y el segmentador, y entrega Secuencias listas para enviar.
// Las pantallas lo conectan al backend en la tarea 15; aquí no se llama a ninguna API.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Cuadro, Secuencia } from "../api/types";
import { useCamara } from "./CamaraContext";
import { cargarDetector, type Detector } from "./holistic";
import { crearSegmentador, tieneManos, type ModoSegmentacion, type MotivoDescarte, type Segmentador } from "./segmenter";

export interface OpcionesCaptura {
  modo?: ModoSegmentacion;
  pausaMs?: number;
  pausaQuietudMs?: number;
  maxDuracionMs?: number;
  maxCuadrosSalida?: number;
}

export interface CapturaSenas {
  /** Pásalo a `<CameraView videoRef={...}>`: es el video del que se leen los puntos. */
  videoRef: RefObject<HTMLVideoElement | null>;
  /** El modelo cargó y la cámara está activa. */
  listo: boolean;
  /** El modelo todavía se está cargando. */
  cargando: boolean;
  /** Mensaje en español si el modelo o la detección fallaron; null si todo va bien. */
  error: string | null;
  manosDetectadas: 0 | 1 | 2;
  /** Referencia mutable al último cuadro detectado (se lee desde el canvas a 60+ fps sin re-renderizar React). */
  cuadroRef: RefObject<Cuadro | null>;
  modo: ModoSegmentacion;
  cambiarModo: (modo: ModoSegmentacion) => void;
  /** Hay un segmento abierto. */
  grabando: boolean;
  /** Modo botón: empieza a grabar la seña. */
  iniciar: () => void;
  /** Modo botón: termina la seña y la entrega. */
  terminar: () => void;
  /** Cierra de inmediato el segmento en curso para reconocer sin esperar pausa. */
  reconocerAhora: () => void;
  /** Registra un receptor de segmentos válidos. Devuelve la función para quitarlo. */
  onSegmento: (cb: (secuencia: Secuencia) => void) => () => void;
  /** Registra un receptor de segmentos descartados por cortos. Devuelve la función para quitarlo. */
  onDescarte: (cb: (motivo: MotivoDescarte) => void) => () => void;
}

function contarManos(cuadro: Cuadro | null): 0 | 1 | 2 {
  if (!cuadro || !tieneManos(cuadro)) return 0;
  return cuadro.mano_izquierda && cuadro.mano_derecha ? 2 : 1;
}

export function useSignCapture(opciones: OpcionesCaptura = {}): CapturaSenas {
  const { estado, stream } = useCamara();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [modo, setModo] = useState<ModoSegmentacion>(opciones.modo ?? "boton");
  const [detector, setDetector] = useState<Detector | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manosDetectadas, setManosDetectadas] = useState<0 | 1 | 2>(0);
  const [grabando, setGrabando] = useState(false);
  const cuadroRef = useRef<Cuadro | null>(null);
  const segmentador = useRef<Segmentador | null>(null);
  const receptores = useRef(new Set<(s: Secuencia) => void>());
  const descartes = useRef(new Set<(m: MotivoDescarte) => void>());
  const modoInicial = useRef(modo);
  const opcionesSeg = useRef({
    pausaMs: opciones.pausaMs,
    pausaQuietudMs: opciones.pausaQuietudMs,
    maxDuracionMs: opciones.maxDuracionMs,
    maxCuadrosSalida: opciones.maxCuadrosSalida,
  });

  const activa = estado === "activa" && stream !== null;

  // Segmentador: uno por montaje.
  useEffect(() => {
    const seg = crearSegmentador(
      {
        modo: modoInicial.current,
        pausaMs: opcionesSeg.current.pausaMs,
        pausaQuietudMs: opcionesSeg.current.pausaQuietudMs,
        maxDuracionMs: opcionesSeg.current.maxDuracionMs,
        maxCuadrosSalida: opcionesSeg.current.maxCuadrosSalida,
      },
      (secuencia) => {
        receptores.current.forEach((cb) => cb(secuencia));
        setGrabando(false);
      },
      (motivo) => {
        descartes.current.forEach((cb) => cb(motivo));
        setGrabando(false);
      },
    );
    segmentador.current = seg;
    return () => {
      segmentador.current = null;
    };
  }, []);

  // Carga perezosa del modelo, solo cuando hay cámara.
  useEffect(() => {
    if (!activa || detector) return;
    let vigente = true;
    cargarDetector()
      .then((d) => {
        if (!vigente) return;
        setDetector(d);
        setError(null);
      })
      .catch(() => {
        if (vigente) setError("No se pudo cargar el modelo de manos. Revisa que los modelos estén en /models y recarga la página.");
      });
    return () => {
      vigente = false;
    };
  }, [activa, detector]);

  // Bucle de detección: se detiene al desmontar, al apagarse la cámara o al fallar.
  useEffect(() => {
    const video = videoRef.current;
    if (!activa || !detector || !video) return;
    let vivo = true;
    let tiempoVisto = -1;
    let rafId = 0;
    let vfcId = 0;

    const paso = () => {
      if (!vivo) return;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.currentTime !== tiempoVisto) {
        tiempoVisto = video.currentTime;
        try {
          const cuadro = detector.detectar(video, performance.now());
          segmentador.current?.procesar(cuadro);
          cuadroRef.current = cuadro;
          setManosDetectadas(contarManos(cuadro));
          setGrabando(segmentador.current?.grabando ?? false);
        } catch {
          vivo = false;
          setError("La detección de manos se detuvo. Recarga la página para intentar de nuevo.");
          return;
        }
      }
      programar();
    };
    const programar = () => {
      if (typeof video.requestVideoFrameCallback === "function") vfcId = video.requestVideoFrameCallback(paso);
      else rafId = requestAnimationFrame(paso);
    };
    programar();

    return () => {
      vivo = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (vfcId && typeof video.cancelVideoFrameCallback === "function") video.cancelVideoFrameCallback(vfcId);
    };
  }, [activa, detector]);

  // Si la cámara se apaga, cualquier segmento a medias se abandona.
  useEffect(() => {
    if (activa) return;
    cuadroRef.current = null;
    setManosDetectadas(0);
    segmentador.current?.reiniciar();
  }, [activa]);

  const cambiarModo = useCallback((nuevo: ModoSegmentacion) => {
    segmentador.current?.cambiarModo(nuevo);
    setModo(nuevo);
    setGrabando(false);
  }, []);

  const iniciar = useCallback(() => {
    segmentador.current?.iniciar();
    setGrabando(segmentador.current?.grabando ?? false);
  }, []);

  const terminar = useCallback(() => {
    segmentador.current?.terminar();
    setGrabando(segmentador.current?.grabando ?? false);
  }, []);

  const reconocerAhora = useCallback(() => {
    segmentador.current?.forzarCierre();
    setGrabando(segmentador.current?.grabando ?? false);
  }, []);

  const onSegmento = useCallback((cb: (secuencia: Secuencia) => void) => {
    receptores.current.add(cb);
    return () => {
      receptores.current.delete(cb);
    };
  }, []);

  const onDescarte = useCallback((cb: (motivo: MotivoDescarte) => void) => {
    descartes.current.add(cb);
    return () => {
      descartes.current.delete(cb);
    };
  }, []);

  const cargando = activa && detector === null && error === null;

  return {
    videoRef,
    listo: activa && detector !== null && error === null,
    cargando,
    error,
    manosDetectadas: activa ? manosDetectadas : 0,
    cuadroRef,
    modo,
    cambiarModo,
    grabando: activa && grabando,
    iniciar,
    terminar,
    reconocerAhora,
    onSegmento,
    onDescarte,
  };
}
