// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Hook que une la cámara compartida, MediaPipe y el segmentador, y entrega Secuencias listas para enviar.
// Las pantallas lo conectan al backend en la tarea 15; aquí no se llama a ninguna API.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Cuadro, Secuencia } from "../api/types";
import { useCamara } from "./CamaraContext";
import { obtenerFuenteFiltrada, type FiltrosCamara } from "./filtrosCamara";
import { cargarDetector, registrarUsoDetector, type Detector } from "./holistic";
import { crearSegmentador, tieneManos, type ModoSegmentacion, type MotivoDescarte, type Segmentador } from "./segmenter";

export interface OpcionesCaptura {
  modo?: ModoSegmentacion;
  /** Cuando es false, MediaPipe sigue dibujando los puntos pero el segmentador no acumula ni descarta señas. */
  activo?: boolean;
  /** Filtros de iluminación/contraste aplicados antes de pasar el cuadro a MediaPipe. */
  filtros?: FiltrosCamara;
  /** Límite opcional de FPS para MediaPipe (ej. 16 durante Cámara Virtual para no saturar GPU/CPU). */
  maxFpsDeteccion?: number;
  pausaMs?: number;
  pausaQuietudMs?: number;
  maxDuracionMs?: number;
  maxCuadrosSalida?: number;
  minCuadrosParaDescarte?: number;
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
  /** Limpia cualquier segmento parcial abierto sin emitir señal ni descarte. */
  reiniciar: () => void;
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
  const activoSegmentador = opciones.activo ?? true;
  const activoSegmentadorRef = useRef(activoSegmentador);
  activoSegmentadorRef.current = activoSegmentador;
  const filtrosRef = useRef<FiltrosCamara | undefined>(opciones.filtros);
  filtrosRef.current = opciones.filtros;
  const maxFpsRef = useRef<number>(opciones.maxFpsDeteccion ?? 0);
  maxFpsRef.current = opciones.maxFpsDeteccion ?? 0;
  const canvasFiltroRef = useRef<HTMLCanvasElement | null>(null);
  const opcionesSeg = useRef({
    pausaMs: opciones.pausaMs,
    pausaQuietudMs: opciones.pausaQuietudMs,
    maxDuracionMs: opciones.maxDuracionMs,
    maxCuadrosSalida: opciones.maxCuadrosSalida,
    minCuadrosParaDescarte: opciones.minCuadrosParaDescarte,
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
        minCuadrosParaDescarte: opcionesSeg.current.minCuadrosParaDescarte,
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

  // Carga perezosa del modelo con conteo de uso: se libera automáticamente de RAM al dejar de usar la cámara.
  useEffect(() => {
    if (!activa) {
      setDetector(null);
      if (canvasFiltroRef.current) {
        canvasFiltroRef.current.width = 0;
        canvasFiltroRef.current.height = 0;
        canvasFiltroRef.current = null;
      }
      return;
    }
    let vigente = true;
    const liberarUso = registrarUsoDetector();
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
      setDetector(null);
      if (canvasFiltroRef.current) {
        canvasFiltroRef.current.width = 0;
        canvasFiltroRef.current.height = 0;
        canvasFiltroRef.current = null;
      }
      liberarUso();
    };
  }, [activa]);

  // Bucle de detección: se detiene al desmontar, al apagarse la cámara o al fallar.
  useEffect(() => {
    const video = videoRef.current;
    if (!activa || !detector || !video) return;
    let vivo = true;
    let tiempoVisto = -1;
    let ultimaDeteccionMs = 0;
    let rafId = 0;
    let vfcId = 0;

    const paso = () => {
      if (!vivo) return;
      const ahora = performance.now();
      const intervaloMin = maxFpsRef.current > 0 ? 1000 / maxFpsRef.current : 0;
      if (
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.currentTime !== tiempoVisto &&
        (intervaloMin === 0 || ahora - ultimaDeteccionMs >= intervaloMin)
      ) {
        tiempoVisto = video.currentTime;
        ultimaDeteccionMs = ahora;
        try {
          if (!canvasFiltroRef.current && typeof document !== "undefined") {
            canvasFiltroRef.current = document.createElement("canvas");
          }
          const fuente = obtenerFuenteFiltrada(video, canvasFiltroRef.current, filtrosRef.current);
          const cuadro = detector.detectar(fuente, ahora);
          if (activoSegmentadorRef.current) {
            segmentador.current?.procesar(cuadro);
          }
          cuadroRef.current = cuadro;
          setManosDetectadas(contarManos(cuadro));
          setGrabando(activoSegmentadorRef.current && (segmentador.current?.grabando ?? false));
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

  // Si la cámara se apaga o se pausa la captura, cualquier segmento a medias se limpia sin emitir falsos errores.
  useEffect(() => {
    if (!activa) {
      cuadroRef.current = null;
      setManosDetectadas(0);
    }
    if (!activa || !activoSegmentador) {
      segmentador.current?.reiniciar();
      setGrabando(false);
    }
  }, [activa, activoSegmentador]);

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

  const reiniciar = useCallback(() => {
    segmentador.current?.reiniciar();
    setGrabando(false);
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
    reiniciar,
    onSegmento,
    onDescarte,
  };
}
