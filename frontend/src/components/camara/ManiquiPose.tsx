// Visor de pose en maniquí animado a 60 fps a partir de una Secuencia de puntos clave (pose + manos).
// Espeja X (1 - x) para coincidir con la vista de cámara que vio la persona al grabar.
import { HolisticLandmarker } from "@mediapipe/tasks-vision";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Cuadro, Punto, Secuencia } from "../../api/types";
import estilos from "./ManiquiPose.module.css";

const ACENTO = "#d4ff3a";
const CUERPO_RELLENO = "rgba(255, 255, 255, 0.08)";
const CUERPO_BORDE = "rgba(244, 244, 245, 0.55)";
const ARTICULACION = "#e4e4e7";
const DOS_PI = Math.PI * 2;
const PAUSA_BUCLE_MS = 380;

interface ManiquiPoseProps {
  secuencia: Secuencia | null;
  cargando?: boolean;
  error?: string | null;
  titulo?: string;
  compacto?: boolean;
}

interface Punto2D {
  x: number;
  y: number;
}

interface Limites {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function recolectarPuntos(cuadro: Cuadro): Punto[] {
  const lista: Punto[] = [];
  if (cuadro.pose) {
    // Parte superior del cuerpo (cabeza, hombros, brazos y caderas) para encuadrar mejor las señas.
    const relevantes = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24];
    for (const i of relevantes) {
      const p = cuadro.pose[i];
      if (p && (p.visibilidad ?? 1) > 0.2) lista.push(p);
    }
  }
  if (cuadro.mano_izquierda) lista.push(...cuadro.mano_izquierda);
  if (cuadro.mano_derecha) lista.push(...cuadro.mano_derecha);
  return lista;
}

function calcularLimites(cuadros: readonly Cuadro[]): Limites {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of cuadros) {
    for (const p of recolectarPuntos(c)) {
      const mx = 1 - p.x;
      if (mx < minX) minX = mx;
      if (mx > maxX) maxX = mx;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0.15, maxX: 0.85, minY: 0.1, maxY: 0.9 };
  }
  const margenX = Math.max(0.08, (maxX - minX) * 0.18);
  const margenY = Math.max(0.08, (maxY - minY) * 0.18);
  return {
    minX: minX - margenX,
    maxX: maxX + margenX,
    minY: minY - margenY,
    maxY: maxY + margenY,
  };
}

function interpolarPuntos(a: readonly Punto[] | null, b: readonly Punto[] | null, t: number): Punto2D[] | null {
  if (a && b && a.length === b.length) {
    return a.map((pa, i) => {
      const pb = b[i]!;
      return {
        x: 1 - (pa.x + (pb.x - pa.x) * t),
        y: pa.y + (pb.y - pa.y) * t,
      };
    });
  }
  const base = a ?? b;
  return base ? base.map((p) => ({ x: 1 - p.x, y: p.y })) : null;
}

function dibujarManiqui(
  ctx: CanvasRenderingContext2D,
  pose: Punto2D[] | null,
  manoIzq: Punto2D[] | null,
  manoDer: Punto2D[] | null,
  limites: Limites,
  ancho: number,
  alto: number,
): void {
  const rangoX = Math.max(0.15, limites.maxX - limites.minX);
  const rangoY = Math.max(0.15, limites.maxY - limites.minY);
  const pad = 16;
  const escala = Math.min((ancho - pad * 2) / rangoX, (alto - pad * 2) / rangoY);
  const offsetX = (ancho - rangoX * escala) / 2 - limites.minX * escala;
  const offsetY = (alto - rangoY * escala) / 2 - limites.minY * escala;

  const aPantalla = (p: Punto2D): Punto2D => ({
    x: p.x * escala + offsetX,
    y: p.y * escala + offsetY,
  });

  // Guía sutil de horizonte para dar sensación de espacio al maniquí.
  ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(14, alto * 0.82);
  ctx.lineTo(ancho - 14, alto * 0.82);
  ctx.stroke();

  if (pose && pose.length >= 17) {
    const hIzq = aPantalla(pose[11]!);
    const hDer = aPantalla(pose[12]!);
    const cIzq = aPantalla(pose[13]!);
    const cDer = aPantalla(pose[14]!);
    const mIzq = aPantalla(pose[15]!);
    const mDer = aPantalla(pose[16]!);
    const centroHombros = { x: (hIzq.x + hDer.x) / 2, y: (hIzq.y + hDer.y) / 2 };
    const anchoHombros = Math.max(24, Math.hypot(hIzq.x - hDer.x, hIzq.y - hDer.y));

    const cadIzq = pose[23] ? aPantalla(pose[23]) : { x: hIzq.x * 0.85 + centroHombros.x * 0.15, y: centroHombros.y + anchoHombros * 1.15 };
    const cadDer = pose[24] ? aPantalla(pose[24]) : { x: hDer.x * 0.85 + centroHombros.x * 0.15, y: centroHombros.y + anchoHombros * 1.15 };

    // Torso estilizado del maniquí.
    ctx.fillStyle = CUERPO_RELLENO;
    ctx.strokeStyle = CUERPO_BORDE;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(hIzq.x, hIzq.y);
    ctx.lineTo(hDer.x, hDer.y);
    ctx.lineTo(cadDer.x, cadDer.y);
    ctx.lineTo(cadIzq.x, cadIzq.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cabeza y cuello del maniquí.
    const nariz = pose[0] ? aPantalla(pose[0]) : { x: centroHombros.x, y: centroHombros.y - anchoHombros * 0.55 };
    const radioCabeza = Math.max(10, Math.min(26, anchoHombros * 0.24));
    const centroCabeza = {
      x: nariz.x,
      y: Math.min(nariz.y, centroHombros.y - radioCabeza * 1.25),
    };
    ctx.beginPath();
    ctx.moveTo(centroHombros.x, centroHombros.y);
    ctx.lineTo(centroCabeza.x, centroCabeza.y + radioCabeza);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(centroCabeza.x, centroCabeza.y, radioCabeza, 0, DOS_PI);
    ctx.fill();
    ctx.stroke();

    // Brazos articulados del maniquí.
    ctx.strokeStyle = "rgba(244, 244, 245, 0.72)";
    ctx.lineWidth = Math.max(3, Math.min(6, anchoHombros * 0.065));
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(hIzq.x, hIzq.y);
    ctx.lineTo(cIzq.x, cIzq.y);
    ctx.lineTo(mIzq.x, mIzq.y);
    ctx.moveTo(hDer.x, hDer.y);
    ctx.lineTo(cDer.x, cDer.y);
    ctx.lineTo(mDer.x, mDer.y);
    ctx.stroke();

    // Articulaciones (hombros, codos, muñecas).
    ctx.fillStyle = ARTICULACION;
    ctx.beginPath();
    for (const j of [hIzq, hDer, cIzq, cDer, mIzq, mDer]) {
      ctx.moveTo(j.x + 3.5, j.y);
      ctx.arc(j.x, j.y, 3.5, 0, DOS_PI);
    }
    ctx.fill();
  }

  // Manos articuladas en acento neón.
  const dibujarMano = (mano: Punto2D[] | null) => {
    if (!mano || mano.length === 0) return;
    const pts = mano.map(aPantalla);
    ctx.strokeStyle = ACENTO;
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const { start, end } of HolisticLandmarker.HAND_CONNECTIONS) {
      const a = pts[start];
      const b = pts[end];
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    ctx.fillStyle = "rgba(212, 255, 58, 0.25)";
    ctx.beginPath();
    for (const p of pts) {
      ctx.moveTo(p.x + 5, p.y);
      ctx.arc(p.x, p.y, 5, 0, DOS_PI);
    }
    ctx.fill();

    ctx.fillStyle = ACENTO;
    ctx.beginPath();
    for (const p of pts) {
      ctx.moveTo(p.x + 2.6, p.y);
      ctx.arc(p.x, p.y, 2.6, 0, DOS_PI);
    }
    ctx.fill();
  };

  dibujarMano(manoIzq);
  dibujarMano(manoDer);
}

export function ManiquiPose({ secuencia, cargando = false, error = null, titulo, compacto = false }: ManiquiPoseProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const progresoRef = useRef<HTMLDivElement>(null);
  const [reproduciendo, setReproduciendo] = useState(true);
  const [velocidad, setVelocidad] = useState<0.5 | 1>(1);

  const cuadros = useMemo(() => secuencia?.cuadros ?? [], [secuencia]);
  const limites = useMemo(() => calcularLimites(cuadros), [cuadros]);

  useEffect(() => {
    const el = canvasRef.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || cuadros.length === 0) return;

    let ancho = 0;
    let alto = 0;
    let dpr = window.devicePixelRatio || 1;
    let tiempoAnimMs = 0;
    let anteriorMs = performance.now();
    let rafId = 0;

    const baseT = cuadros[0]!.t_ms;
    const tiempos = cuadros.map((c, i) => Math.max(0, c.t_ms - baseT) || i * 33);
    const duracionMs = Math.max(400, tiempos[tiempos.length - 1] ?? cuadros.length * 33);
    const cicloMs = duracionMs + PAUSA_BUCLE_MS;

    const sincronizarTamano = () => {
      const nuevoDpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      el.width = Math.round(w * nuevoDpr);
      el.height = Math.round(h * nuevoDpr);
      ancho = w;
      alto = h;
      dpr = nuevoDpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    sincronizarTamano();
    const obs = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sincronizarTamano) : null;
    obs?.observe(el);

    const dibujarInstante = (tMs: number) => {
      if (ancho === 0 || alto === 0) sincronizarTamano();
      if (ancho <= 0 || alto <= 0) return;
      const tClamped = Math.min(tMs, duracionMs);
      let idx = 0;
      while (idx < tiempos.length - 2 && tiempos[idx + 1]! < tClamped) idx += 1;
      const a = cuadros[idx]!;
      const b = cuadros[Math.min(idx + 1, cuadros.length - 1)]!;
      const span = Math.max(1, (tiempos[idx + 1] ?? duracionMs) - tiempos[idx]!);
      const frac = Math.max(0, Math.min(1, (tClamped - tiempos[idx]!) / span));

      ctx.clearRect(0, 0, ancho, alto);
      dibujarManiqui(
        ctx,
        interpolarPuntos(a.pose, b.pose, frac),
        interpolarPuntos(a.mano_izquierda, b.mano_izquierda, frac),
        interpolarPuntos(a.mano_derecha, b.mano_derecha, frac),
        limites,
        ancho,
        alto,
      );
      if (progresoRef.current) {
        progresoRef.current.style.transform = `scaleX(${Math.min(1, tClamped / duracionMs)})`;
      }
    };

    dibujarInstante(0);

    const paso = (ahoraMs: number) => {
      const dt = Math.min(50, Math.max(0, ahoraMs - anteriorMs));
      anteriorMs = ahoraMs;
      if (reproduciendo) {
        tiempoAnimMs = (tiempoAnimMs + dt * velocidad) % cicloMs;
        dibujarInstante(tiempoAnimMs);
      }
      rafId = requestAnimationFrame(paso);
    };

    rafId = requestAnimationFrame(paso);
    return () => {
      cancelAnimationFrame(rafId);
      obs?.disconnect();
    };
  }, [cuadros, limites, reproduciendo, velocidad]);

  return (
    <div className={[estilos.caja, compacto ? estilos.compacto : ""].join(" ")}>
      {titulo ? <p className={estilos.titulo}>{titulo}</p> : null}
      <div className={estilos.escenario}>
        {cargando ? (
          <p className={estilos.estado}>Cargando pose del maniquí…</p>
        ) : error ? (
          <p className={estilos.estado}>{error}</p>
        ) : cuadros.length === 0 ? (
          <p className={estilos.estado}>Este gesto no tiene pose guardada todavía. Regrábalo para verlo en el maniquí.</p>
        ) : (
          <>
            <canvas ref={canvasRef} className={estilos.canvas} aria-label="Vista previa animada de la pose en maniquí" />
            <div className={estilos.barra} aria-hidden="true">
              <div ref={progresoRef} className={estilos.barraValor} />
            </div>
            <div className={estilos.controles}>
              <button
                type="button"
                className={estilos.control}
                onClick={() => setReproduciendo((v) => !v)}
              >
                {reproduciendo ? "Pausar" : "Reproducir"}
              </button>
              <button
                type="button"
                className={estilos.control}
                onClick={() => setVelocidad((v) => (v === 1 ? 0.5 : 1))}
              >
                {velocidad === 1 ? "1×" : "0,5×"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
