// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Canvas sobre el video que dibuja los puntos y huesos de manos y pose en color acento.
// Va en espejo igual que el video; los puntos del cuadro siguen sin espejar.
import { HolisticLandmarker } from "@mediapipe/tasks-vision";
import { useEffect, useRef, type RefObject } from "react";
import type { Cuadro, Punto } from "../../api/types";
import { proyectar } from "../../camera/proyeccion";
import estilos from "./camara.module.css";

const ACENTO = "#d4ff3a";

interface PuntosOverlayProps {
  cuadro: Cuadro | null;
  /** Video sobre el que va, para respetar su proporción y recorte. */
  videoRef: RefObject<HTMLVideoElement | null>;
}

function dibujar(
  ctx: CanvasRenderingContext2D,
  puntos: Punto[] | null,
  conexiones: { start: number; end: number }[],
  proyeccion: (p: Punto) => { x: number; y: number },
  radio: number,
  ancho: number,
): void {
  if (!puntos) return;
  const pantalla = puntos.map(proyeccion);
  ctx.lineWidth = ancho;
  ctx.beginPath();
  for (const { start, end } of conexiones) {
    const a = pantalla[start];
    const b = pantalla[end];
    if (!a || !b) continue;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
  for (const p of pantalla) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, radio, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function PuntosOverlay({ cuadro, videoRef }: PuntosOverlayProps) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const ancho = el.clientWidth;
    const alto = el.clientHeight;
    if (el.width !== Math.round(ancho * dpr) || el.height !== Math.round(alto * dpr)) {
      el.width = Math.round(ancho * dpr);
      el.height = Math.round(alto * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ancho, alto);
    if (!cuadro) return;
    const vw = videoRef.current?.videoWidth ?? 0;
    const vh = videoRef.current?.videoHeight ?? 0;
    const proyeccion = (p: Punto) => proyectar(p, vw, vh, ancho, alto);
    ctx.strokeStyle = ACENTO;
    ctx.fillStyle = ACENTO;
    ctx.lineCap = "round";
    ctx.globalAlpha = 0.55;
    dibujar(ctx, cuadro.pose, HolisticLandmarker.POSE_CONNECTIONS, proyeccion, 2.5, 2);
    ctx.globalAlpha = 1;
    dibujar(ctx, cuadro.mano_izquierda, HolisticLandmarker.HAND_CONNECTIONS, proyeccion, 3.5, 2.5);
    dibujar(ctx, cuadro.mano_derecha, HolisticLandmarker.HAND_CONNECTIONS, proyeccion, 3.5, 2.5);
  }, [cuadro, videoRef]);

  return <canvas ref={canvas} className={estilos.puntos} aria-hidden="true" />;
}
