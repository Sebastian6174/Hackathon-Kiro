// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Canvas sobre el video que dibuja los puntos y huesos de manos y pose en color acento.
// Corre en su propio bucle requestAnimationFrame a 60+ fps con suavizado adaptativo, sin depender de re-renders de React.
// Va en espejo igual que el video; los puntos del cuadro siguen sin espejar.
import { HolisticLandmarker } from "@mediapipe/tasks-vision";
import { useEffect, useRef, type RefObject } from "react";
import type { Cuadro } from "../../api/types";
import { crearSuavizador, type Punto2D } from "../../camera/suavizado";
import estilos from "./camara.module.css";

const ACENTO = "#d4ff3a";
const DOS_PI = Math.PI * 2;

interface PuntosOverlayProps {
  /** Referencia mutable al último cuadro detectado (sin disparar re-renders de React). */
  cuadroRef?: RefObject<Cuadro | null>;
  /** Cuadro controlado opcional si no se pasa `cuadroRef`. */
  cuadro?: Cuadro | null;
  /** Video sobre el que va, para respetar su proporción y recorte. */
  videoRef: RefObject<HTMLVideoElement | null>;
}

interface ProyeccionRapida {
  escalaX: number;
  escalaY: number;
  desfaseX: number;
  desfaseY: number;
}

function crearProyeccion(vw: number, vh: number, ancho: number, alto: number): ProyeccionRapida {
  if (vw <= 0 || vh <= 0) {
    return { escalaX: ancho, escalaY: alto, desfaseX: 0, desfaseY: 0 };
  }
  const escala = Math.max(ancho / vw, alto / vh);
  return {
    escalaX: vw * escala,
    escalaY: vh * escala,
    desfaseX: (ancho - vw * escala) / 2,
    desfaseY: (alto - vh * escala) / 2,
  };
}

function dibujarGrupo(
  ctx: CanvasRenderingContext2D,
  puntos: readonly Punto2D[] | null,
  opacidad: number,
  conexiones: { start: number; end: number }[],
  proy: ProyeccionRapida,
  radio: number,
  anchoLinea: number,
  halo: boolean,
): void {
  if (!puntos || opacidad <= 0.005) return;

  const n = puntos.length;
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const p = puntos[i]!;
    xs[i] = p.x * proy.escalaX + proy.desfaseX;
    ys[i] = p.y * proy.escalaY + proy.desfaseY;
  }

  // Huesos en una sola pasada.
  ctx.globalAlpha = opacidad;
  ctx.lineWidth = anchoLinea;
  ctx.beginPath();
  for (let i = 0; i < conexiones.length; i += 1) {
    const { start, end } = conexiones[i]!;
    if (start >= n || end >= n) continue;
    ctx.moveTo(xs[start]!, ys[start]!);
    ctx.lineTo(xs[end]!, ys[end]!);
  }
  ctx.stroke();

  // Halo suave en manos (sin shadowBlur costoso).
  if (halo) {
    const radioHalo = radio * 1.95;
    ctx.globalAlpha = opacidad * 0.22;
    ctx.beginPath();
    for (let i = 0; i < n; i += 1) {
      const x = xs[i]!;
      const y = ys[i]!;
      ctx.moveTo(x + radioHalo, y);
      ctx.arc(x, y, radioHalo, 0, DOS_PI);
    }
    ctx.fill();
  }

  // Todos los puntos del grupo en un único beginPath + fill.
  ctx.globalAlpha = opacidad;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const x = xs[i]!;
    const y = ys[i]!;
    ctx.moveTo(x + radio, y);
    ctx.arc(x, y, radio, 0, DOS_PI);
  }
  ctx.fill();
}

export function PuntosOverlay({ cuadroRef, cuadro, videoRef }: PuntosOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cuadroPropRef = useRef<Cuadro | null>(cuadro ?? null);

  useEffect(() => {
    cuadroPropRef.current = cuadro ?? null;
  }, [cuadro]);

  useEffect(() => {
    const el = canvasRef.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;

    const suavizador = crearSuavizador();
    let ancho = 0;
    let alto = 0;
    let dpr = window.devicePixelRatio || 1;
    let teniaContenido = false;
    let anteriorMs = performance.now();
    let rafId = 0;

    const sincronizarTamano = () => {
      const nuevoDpr = window.devicePixelRatio || 1;
      const nuevoAncho = el.clientWidth;
      const nuevoAlto = el.clientHeight;
      if (nuevoAncho <= 0 || nuevoAlto <= 0) return;
      const pixAncho = Math.round(nuevoAncho * nuevoDpr);
      const pixAlto = Math.round(nuevoAlto * nuevoDpr);
      if (el.width !== pixAncho || el.height !== pixAlto || dpr !== nuevoDpr) {
        el.width = pixAncho;
        el.height = pixAlto;
        dpr = nuevoDpr;
      }
      ancho = nuevoAncho;
      alto = nuevoAlto;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = ACENTO;
      ctx.fillStyle = ACENTO;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    };

    sincronizarTamano();
    const observador = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sincronizarTamano) : null;
    observador?.observe(el);

    const fotograma = (ahoraMs: number) => {
      const dtSeg = Math.max(0.001, (ahoraMs - anteriorMs) / 1000);
      anteriorMs = ahoraMs;

      if (ancho === 0 || alto === 0) sincronizarTamano();

      const objetivo = cuadroRef ? cuadroRef.current : cuadroPropRef.current;
      const estado = suavizador.actualizar(objetivo, ahoraMs, dtSeg);

      if (!estado.hayContenido) {
        if (teniaContenido && ancho > 0 && alto > 0) {
          ctx.clearRect(0, 0, ancho, alto);
          teniaContenido = false;
        }
      } else if (ancho > 0 && alto > 0) {
        teniaContenido = true;
        ctx.clearRect(0, 0, ancho, alto);
        const video = videoRef.current;
        const proy = crearProyeccion(video?.videoWidth ?? 0, video?.videoHeight ?? 0, ancho, alto);

        dibujarGrupo(ctx, estado.pose.puntos, estado.pose.opacidad * 0.5, HolisticLandmarker.POSE_CONNECTIONS, proy, 2.4, 2, false);
        dibujarGrupo(ctx, estado.manoIzquierda.puntos, estado.manoIzquierda.opacidad, HolisticLandmarker.HAND_CONNECTIONS, proy, 3.4, 2.4, true);
        dibujarGrupo(ctx, estado.manoDerecha.puntos, estado.manoDerecha.opacidad, HolisticLandmarker.HAND_CONNECTIONS, proy, 3.4, 2.4, true);
      }

      rafId = requestAnimationFrame(fotograma);
    };

    rafId = requestAnimationFrame(fotograma);

    return () => {
      cancelAnimationFrame(rafId);
      observador?.disconnect();
      suavizador.reiniciar();
    };
  }, [cuadroRef, videoRef]);

  return <canvas ref={canvasRef} className={estilos.puntos} role="presentation" />;
}
