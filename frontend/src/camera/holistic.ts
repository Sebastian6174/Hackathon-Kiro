// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Puntos clave con MediaPipe en el navegador, con modelos y WASM servidos desde /models (sin CDN).
// Primero intenta HolisticLandmarker; si no carga, usa HandLandmarker + PoseLandmarker.
// Sin cara: solo pose y manos. Los puntos salen SIN espejar, tal como los entrega MediaPipe
// (el video se ve en espejo solo por CSS).
import {
  FilesetResolver,
  HandLandmarker,
  HolisticLandmarker,
  PoseLandmarker,
  type HandLandmarkerResult,
  type HolisticLandmarkerResult,
  type PoseLandmarkerResult,
} from "@mediapipe/tasks-vision";
import type { Cuadro, Punto } from "../api/types";

export const PUNTOS_POSE = 33;
export const PUNTOS_MANO = 21;

interface PuntoMediaPipe {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface Detector {
  detectar: (fuente: HTMLVideoElement | HTMLCanvasElement, t_ms: number) => Cuadro;
  cerrar: () => void;
  /** Modelo en uso, para mostrarlo en diagnóstico. */
  nombre: "holistic" | "mano+pose";
}

/** Convierte puntos de MediaPipe a puntos del contrato; devuelve null si no hay el número esperado. */
export function aPuntos(lista: readonly PuntoMediaPipe[] | undefined, esperados: number): Punto[] | null {
  if (!lista || lista.length !== esperados) return null;
  return lista.map((p) => {
    const punto: Punto = { x: p.x, y: p.y, z: p.z };
    if (typeof p.visibility === "number") punto.visibilidad = Math.min(1, Math.max(0, p.visibility));
    return punto;
  });
}

export function cuadroDeHolistic(r: HolisticLandmarkerResult, t_ms: number): Cuadro {
  return {
    t_ms: Math.round(t_ms),
    pose: aPuntos(r.poseLandmarks[0], PUNTOS_POSE),
    mano_izquierda: aPuntos(r.leftHandLandmarks[0], PUNTOS_MANO),
    mano_derecha: aPuntos(r.rightHandLandmarks[0], PUNTOS_MANO),
  };
}

/**
 * HandLandmarker etiqueta la mano suponiendo una imagen en espejo (selfie). Como enviamos el video sin
 * espejar, "Left" es en realidad la mano derecha de la persona y viceversa; por eso se invierte.
 */
export function cuadroDeManoYPose(manos: HandLandmarkerResult, pose: PoseLandmarkerResult, t_ms: number): Cuadro {
  let izquierda: Punto[] | null = null;
  let derecha: Punto[] | null = null;
  manos.landmarks.forEach((puntos, i) => {
    const etiqueta = manos.handedness[i]?.[0]?.categoryName;
    const convertidos = aPuntos(puntos, PUNTOS_MANO);
    if (etiqueta === "Left") derecha = derecha ?? convertidos;
    else if (etiqueta === "Right") izquierda = izquierda ?? convertidos;
  });
  return {
    t_ms: Math.round(t_ms),
    pose: aPuntos(pose.landmarks[0], PUNTOS_POSE),
    mano_izquierda: izquierda,
    mano_derecha: derecha,
  };
}

function base(): string {
  const raiz = import.meta.env.BASE_URL;
  return `${raiz.endsWith("/") ? raiz : `${raiz}/`}models`;
}

/** Evita el error de MediaPipe por marcas de tiempo repetidas o que retroceden. */
function marcaCreciente(): (t: number) => number {
  let ultima = -1;
  return (t) => {
    const siguiente = Math.max(Math.round(t), ultima + 1);
    ultima = siguiente;
    return siguiente;
  };
}

type Delegado = "GPU" | "CPU";

/** Intenta con GPU y, si el navegador no lo permite, con CPU. */
async function conDelegado<T>(crear: (delegado: Delegado) => Promise<T>): Promise<T> {
  try {
    return await crear("GPU");
  } catch {
    return crear("CPU");
  }
}

async function cargarHolistic(wasm: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>): Promise<Detector> {
  const modelo = await conDelegado((delegate) =>
    HolisticLandmarker.createFromOptions(wasm, {
      baseOptions: { modelAssetPath: `${base()}/holistic_landmarker.task`, delegate },
      runningMode: "VIDEO",
      outputFaceBlendshapes: false,
      outputPoseSegmentationMasks: false,
    }),
  );
  const marca = marcaCreciente();
  return {
    nombre: "holistic",
    detectar: (video, t_ms) => cuadroDeHolistic(modelo.detectForVideo(video, marca(t_ms)), t_ms),
    cerrar: () => modelo.close(),
  };
}

async function cargarManoYPose(wasm: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>): Promise<Detector> {
  const manos = await conDelegado((delegate) =>
    HandLandmarker.createFromOptions(wasm, {
      baseOptions: { modelAssetPath: `${base()}/hand_landmarker.task`, delegate },
      runningMode: "VIDEO",
      numHands: 2,
    }),
  );
  const pose = await conDelegado((delegate) =>
    PoseLandmarker.createFromOptions(wasm, {
      baseOptions: { modelAssetPath: `${base()}/pose_landmarker_lite.task`, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
    }),
  );
  const marca = marcaCreciente();
  return {
    nombre: "mano+pose",
    detectar: (video, t_ms) => {
      const t = marca(t_ms);
      return cuadroDeManoYPose(manos.detectForVideo(video, t), pose.detectForVideo(video, t), t_ms);
    },
    cerrar: () => {
      manos.close();
      pose.close();
    },
  };
}

let promesa: Promise<Detector> | null = null;
let consumidoresActivos = 0;
let temporizadorDescarga: number | null = null;
const TIEMPO_DESCARGA_IDLE_MS = 45_000;

function cancelarDescargaPendiente(): void {
  if (temporizadorDescarga !== null) {
    window.clearTimeout(temporizadorDescarga);
    temporizadorDescarga = null;
  }
}

/** Cierra explícitamente el detector MediaPipe (libera ~300-450 MB de WASM/WebGL cuando no hay cámara activa). */
export function liberarDetectorSiInactivo(): void {
  cancelarDescargaPendiente();
  if (consumidoresActivos > 0 || !promesa) return;
  const actual = promesa;
  promesa = null;
  void actual
    .then((d) => {
      try {
        d.cerrar();
      } catch {
        /* ignorar */
      }
    })
    .catch(() => undefined);
}

/** Carga el detector una sola vez; las llamadas siguientes reciben la misma promesa. Si falla, se puede reintentar. */
export function cargarDetector(): Promise<Detector> {
  cancelarDescargaPendiente();
  if (!promesa) {
    promesa = (async () => {
      const wasm = await FilesetResolver.forVisionTasks(`${base()}/wasm`);
      try {
        return await cargarHolistic(wasm);
      } catch (errorHolistic) {
        console.warn("Holistic no cargó; se usa mano + pose.", errorHolistic);
        return cargarManoYPose(wasm);
      }
    })();
    promesa.catch(() => {
      promesa = null;
    });
  }
  return promesa;
}

/** Registra un consumidor activo del detector y devuelve su función de liberación con descarga diferida por inactividad. */
export function registrarUsoDetector(): () => void {
  consumidoresActivos += 1;
  cancelarDescargaPendiente();
  let liberado = false;
  return () => {
    if (liberado) return;
    liberado = true;
    consumidoresActivos = Math.max(0, consumidoresActivos - 1);
    if (consumidoresActivos === 0 && typeof window !== "undefined") {
      cancelarDescargaPendiente();
      temporizadorDescarga = window.setTimeout(() => {
        temporizadorDescarga = null;
        liberarDetectorSiInactivo();
      }, TIEMPO_DESCARGA_IDLE_MS);
    }
  };
}

/** Detecta pose y manos del fotograma actual del video o canvas filtrado. */
export async function detectar(fuente: HTMLVideoElement | HTMLCanvasElement, t_ms: number): Promise<Cuadro> {
  const detector = await cargarDetector();
  return detector.detectar(fuente, t_ms);
}
