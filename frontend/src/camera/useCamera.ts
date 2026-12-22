// Persona 1 · Frontend · spec frontend-app
// Tarea 3.1. Cámara real del dispositivo: pide permiso, lista las cámaras disponibles y permite cambiar de una a otra.
// El video solo se muestra en esta ventana; nunca se graba ni se envía (principio del producto).
import { useCallback, useEffect, useRef, useState } from "react";

export type EstadoCamara = "inactiva" | "solicitando" | "activa" | "negada" | "sin-camara" | "error";

export interface DispositivoCamara {
  id: string;
  etiqueta: string;
}

export interface InfoCamara {
  etiqueta: string;
  fps: number | null;
  ancho: number | null;
  alto: number | null;
}

export interface CamaraControl {
  estado: EstadoCamara;
  stream: MediaStream | null;
  dispositivos: DispositivoCamara[];
  dispositivoId: string | null;
  info: InfoCamara | null;
  mensaje: string;
  /** Cuenta un uso de la cámara; la enciende si estaba apagada. Devuelve la función que libera ese uso. */
  usar: () => () => void;
  elegir: (id: string) => void;
  reintentar: () => void;
}

const CLAVE_ALMACEN = "senas-vivas.camara";
const ESPERA_APAGADO_MS = 400;

function leerGuardada(): string | null {
  try {
    return window.localStorage.getItem(CLAVE_ALMACEN);
  } catch {
    return null;
  }
}

function guardar(id: string): void {
  try {
    window.localStorage.setItem(CLAVE_ALMACEN, id);
  } catch {
    /* sin almacenamiento disponible: se ignora */
  }
}

/** Traduce el error del navegador a un estado y un mensaje en español. */
export function interpretarError(error: unknown): { estado: EstadoCamara; mensaje: string } {
  const nombre = error instanceof DOMException ? error.name : "";
  if (nombre === "NotAllowedError" || nombre === "SecurityError") {
    return {
      estado: "negada",
      mensaje: "No tengo permiso para usar la cámara. Actívalo en la barra de direcciones o en los ajustes del navegador.",
    };
  }
  if (nombre === "NotFoundError" || nombre === "OverconstrainedError") {
    return { estado: "sin-camara", mensaje: "No encuentro ninguna cámara conectada." };
  }
  if (nombre === "NotReadableError" || nombre === "AbortError") {
    return { estado: "error", mensaje: "La cámara está siendo usada por otra aplicación. Ciérrala e intenta de nuevo." };
  }
  return { estado: "error", mensaje: "No se pudo abrir la cámara." };
}

export function useCamera(): CamaraControl {
  const [estado, setEstado] = useState<EstadoCamara>("inactiva");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [dispositivos, setDispositivos] = useState<DispositivoCamara[]>([]);
  const [dispositivoId, setDispositivoId] = useState<string | null>(null);
  const [info, setInfo] = useState<InfoCamara | null>(null);
  const [mensaje, setMensaje] = useState("");

  const streamRef = useRef<MediaStream | null>(null);
  const usosRef = useRef(0);
  const apagarRef = useRef<number | null>(null);
  const preferidaRef = useRef<string | null>(leerGuardada());
  const abriendoRef = useRef(0);

  const listarDispositivos = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const todos = await navigator.mediaDevices.enumerateDevices();
    const camaras = todos
      .filter((d) => d.kind === "videoinput")
      .map((d, i) => ({ id: d.deviceId, etiqueta: d.label || `Cámara ${i + 1}` }));
    setDispositivos(camaras);
  }, []);

  const detener = useCallback(() => {
    abriendoRef.current += 1;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStream(null);
    setInfo(null);
    setEstado((e) => (e === "activa" || e === "solicitando" ? "inactiva" : e));
  }, []);

  const abrir = useCallback(
    async (id: string | null) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setEstado("error");
        setMensaje("Este navegador no permite usar la cámara.");
        return;
      }
      const intento = ++abriendoRef.current;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setStream(null);
      setEstado("solicitando");
      setMensaje("");

      const base: MediaTrackConstraints = {
        width: { ideal: 960, max: 1280 },
        height: { ideal: 540, max: 720 },
        frameRate: { ideal: 24, max: 30 },
      };
      try {
        let nuevo: MediaStream;
        try {
          nuevo = await navigator.mediaDevices.getUserMedia({
            video: id ? { ...base, deviceId: { exact: id } } : base,
            audio: false,
          });
        } catch (error) {
          // La cámara guardada ya no existe: se vuelve a la predeterminada en lugar de fallar.
          if (id && error instanceof DOMException && error.name === "OverconstrainedError") {
            nuevo = await navigator.mediaDevices.getUserMedia({ video: base, audio: false });
          } else {
            throw error;
          }
        }
        if (intento !== abriendoRef.current) {
          nuevo.getTracks().forEach((t) => t.stop());
          return;
        }
        const pista = nuevo.getVideoTracks()[0];
        const ajustes = pista?.getSettings() ?? {};
        streamRef.current = nuevo;
        setStream(nuevo);
        setDispositivoId(ajustes.deviceId ?? id);
        setInfo({
          etiqueta: pista?.label || "Cámara",
          fps: ajustes.frameRate ? Math.round(ajustes.frameRate) : null,
          ancho: ajustes.width ?? null,
          alto: ajustes.height ?? null,
        });
        setEstado("activa");
        await listarDispositivos();
      } catch (error) {
        if (intento !== abriendoRef.current) return;
        const { estado: nuevoEstado, mensaje: texto } = interpretarError(error);
        setEstado(nuevoEstado);
        setMensaje(texto);
      }
    },
    [listarDispositivos],
  );

  const usar = useCallback(() => {
    usosRef.current += 1;
    if (apagarRef.current !== null) {
      window.clearTimeout(apagarRef.current);
      apagarRef.current = null;
    }
    if (!streamRef.current) void abrir(preferidaRef.current);
    let liberado = false;
    return () => {
      if (liberado) return;
      liberado = true;
      usosRef.current -= 1;
      if (usosRef.current <= 0) {
        // Pequeña espera: al cambiar de pantalla la cámara no se apaga y se vuelve a encender.
        apagarRef.current = window.setTimeout(() => {
          if (usosRef.current <= 0) detener();
        }, ESPERA_APAGADO_MS);
      }
    };
  }, [abrir, detener]);

  const elegir = useCallback(
    (id: string) => {
      preferidaRef.current = id;
      guardar(id);
      void abrir(id);
    },
    [abrir],
  );

  const reintentar = useCallback(() => void abrir(preferidaRef.current), [abrir]);

  // Si se conecta o desconecta una cámara, se actualiza la lista.
  useEffect(() => {
    const dispositivosMedia = navigator.mediaDevices;
    if (!dispositivosMedia?.addEventListener) return;
    const alCambiar = () => void listarDispositivos();
    dispositivosMedia.addEventListener("devicechange", alCambiar);
    return () => dispositivosMedia.removeEventListener("devicechange", alCambiar);
  }, [listarDispositivos]);

  // Al cerrar la app se apaga la cámara.
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return { estado, stream, dispositivos, dispositivoId, info, mensaje, usar, elegir, reintentar };
}
