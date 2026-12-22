// Flor de Iris en 3D interactiva (Canvas 2D con malla paramétrica 3D, iluminación dinámica y pinceladas de acuarela).
import { useEffect, useRef, useState } from "react";
import {
  reproducirSonidoFlorApertura,
  reproducirSonidoFlorCierre,
} from "../../lib/sonidosUi";
import estilos from "./FlorIris3D.module.css";

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Cara3D {
  puntos: [Vec3, Vec3, Vec3, Vec3];
  normal: Vec3;
  zMedio: number;
  r: number;
  g: number;
  b: number;
  a: number;
  bordeAlpha: number;
  esVena?: boolean;
  brilloEspecular: number;
}

interface ParticulaPolen {
  angulo: number;
  radio: number;
  altura: number;
  velocidad: number;
  tamano: number;
  fase: number;
  tono: "lima" | "violeta" | "agua";
  impulsoR: number;
  impulsoY: number;
}

interface FlorIris3DProps {
  /** Posición normalizada global del ratón (-1..1) para paralaje suave en toda la página. */
  punteroRef: React.MutableRefObject<{ x: number; y: number }>;
  /** Si el sonido de la pantalla de inicio está activo (habilita los tonos mágicos de apertura/cierre). */
  sonidoActivo?: boolean;
  /** Callback opcional al hacer clic sobre la flor (ej.: pulso sutil en la ambientación). */
  alFlorecer?: () => void;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function suavizarCubica(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function rotarPunto(p: Vec3, yaw: number, pitch: number, roll: number): Vec3 {
  // Rotación Y (yaw)
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  const y1 = p.y;

  // Rotación X (pitch)
  const cx = Math.cos(pitch);
  const sx = Math.sin(pitch);
  const y2 = y1 * cx - z1 * sx;
  const z2 = y1 * sx + z1 * cx;

  // Rotación Z (roll leve)
  const cz = Math.cos(roll);
  const sz = Math.sin(roll);
  return {
    x: x1 * cz - y2 * sz,
    y: x1 * sz + y2 * cz,
    z: z2,
  };
}

function rotarYLocal(x: number, y: number, z: number, angulo: number): Vec3 {
  const c = Math.cos(angulo);
  const s = Math.sin(angulo);
  return {
    x: x * c - z * s,
    y,
    z: x * s + z * c,
  };
}

function normalDeCara(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const mag = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / mag, y: ny / mag, z: nz / mag };
}

function mezclarRGB(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number,
): [number, number, number] {
  const k = clamp(t, 0, 1);
  return [
    lerp(c1[0], c2[0], k),
    lerp(c1[1], c2[1], k),
    lerp(c1[2], c2[2], k),
  ];
}

/** Genera la capa de acuarela orgánica en un canvas offscreen para 60 fps sin costo de blur en tiempo real. */
function crearLienzoAcuarela(ancho: number, alto: number): HTMLCanvasElement {
  const off = document.createElement("canvas");
  off.width = Math.max(1, Math.round(ancho));
  off.height = Math.max(1, Math.round(alto));
  const ctx = off.getContext("2d");
  if (!ctx) return off;

  const cx = off.width * 0.5;
  const cy = off.height * 0.5;
  const baseR = Math.min(off.width * 0.55, off.height * 0.9) * 0.52;

  // Veladuras de acuarela (índigo botánico, lavanda, aguamarina y lima-oro suave de Iris)
  const manchas: Array<{
    dx: number;
    dy: number;
    rx: number;
    ry: number;
    rot: number;
    colores: Array<[number, string]>;
  }> = [
    {
      dx: -baseR * 0.22,
      dy: -baseR * 0.16,
      rx: baseR * 0.96,
      ry: baseR * 0.78,
      rot: -0.35,
      colores: [
        [0, "rgba(104, 84, 198, 0.26)"],
        [0.48, "rgba(74, 62, 152, 0.14)"],
        [0.82, "rgba(56, 48, 120, 0.05)"],
        [1, "rgba(56, 48, 120, 0)"],
      ],
    },
    {
      dx: baseR * 0.28,
      dy: -baseR * 0.05,
      rx: baseR * 0.88,
      ry: baseR * 0.72,
      rot: 0.42,
      colores: [
        [0, "rgba(56, 156, 174, 0.20)"],
        [0.52, "rgba(44, 114, 146, 0.10)"],
        [1, "rgba(44, 114, 146, 0)"],
      ],
    },
    {
      dx: 0,
      dy: baseR * 0.04,
      rx: baseR * 0.62,
      ry: baseR * 0.54,
      rot: 0.1,
      colores: [
        [0, "rgba(215, 255, 63, 0.18)"],
        [0.45, "rgba(176, 224, 92, 0.09)"],
        [1, "rgba(176, 224, 92, 0)"],
      ],
    },
    {
      dx: -baseR * 0.14,
      dy: baseR * 0.34,
      rx: baseR * 0.78,
      ry: baseR * 0.58,
      rot: -0.18,
      colores: [
        [0, "rgba(128, 92, 206, 0.16)"],
        [0.55, "rgba(72, 134, 128, 0.08)"],
        [1, "rgba(72, 134, 128, 0)"],
      ],
    },
    {
      dx: baseR * 0.12,
      dy: -baseR * 0.36,
      rx: baseR * 0.68,
      ry: baseR * 0.48,
      rot: 0.22,
      colores: [
        [0, "rgba(174, 142, 240, 0.15)"],
        [0.6, "rgba(104, 84, 198, 0.06)"],
        [1, "rgba(104, 84, 198, 0)"],
      ],
    },
  ];

  for (const m of manchas) {
    ctx.save();
    ctx.translate(cx + m.dx, cy + m.dy);
    ctx.rotate(m.rot);
    ctx.scale(1, m.ry / m.rx);
    const grad = ctx.createRadialGradient(0, 0, m.rx * 0.06, 0, 0, m.rx);
    for (const [stop, color] of m.colores) {
      grad.addColorStop(stop, color);
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, m.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Anillos sutiles de pigmento de acuarela (efecto borde húmedo)
  const anillos = [
    { x: cx - baseR * 0.16, y: cy - baseR * 0.1, r: baseR * 0.72, color: "rgba(148, 124, 232, 0.09)" },
    { x: cx + baseR * 0.18, y: cy + baseR * 0.06, r: baseR * 0.64, color: "rgba(92, 192, 198, 0.08)" },
    { x: cx, y: cy - baseR * 0.02, r: baseR * 0.48, color: "rgba(215, 255, 63, 0.07)" },
  ];
  for (const an of anillos) {
    ctx.save();
    ctx.strokeStyle = an.color;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const onda = 1 + Math.sin(a * 3 + 0.8) * 0.06 + Math.cos(a * 5 - 0.4) * 0.035;
      const px = an.x + Math.cos(a) * an.r * onda;
      const py = an.y + Math.sin(a) * an.r * 0.92 * onda;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  return off;
}

function crearParticulasIniciales(): ParticulaPolen[] {
  const tonos: Array<"lima" | "violeta" | "agua"> = ["lima", "violeta", "agua"];
  return Array.from({ length: 42 }, (_, i) => ({
    angulo: (i / 42) * Math.PI * 2 + (i % 5) * 0.31,
    radio: 0.75 + ((i * 37) % 100) / 55,
    altura: -1.1 + ((i * 53) % 100) / 42,
    velocidad: (0.12 + ((i * 19) % 10) * 0.022) * (i % 2 === 0 ? 1 : -0.8),
    tamano: 1.3 + ((i * 13) % 10) * 0.26,
    fase: i * 0.77,
    tono: tonos[i % 3]!,
    impulsoR: 0,
    impulsoY: 0,
  }));
}

export function FlorIris3D({ punteroRef, sonidoActivo = true, alFlorecer }: FlorIris3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const alFlorecerRef = useRef(alFlorecer);
  alFlorecerRef.current = alFlorecer;
  const sonidoActivoRef = useRef(sonidoActivo);
  sonidoActivoRef.current = sonidoActivo;
  const [estaAbierta, setEstaAbierta] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let anchoCss = canvas.clientWidth || 460;
    let altoCss = canvas.clientHeight || 460;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    // La capa de acuarela son degradados suaves: a 0.45× ahorra ~90 % de VRAM/RAM con el mismo aspecto visual.
    let lienzoAcuarela = crearLienzoAcuarela(anchoCss * 0.45, altoCss * 0.45);

    const ajustarTamano = () => {
      anchoCss = Math.max(240, canvas.clientWidth || 460);
      altoCss = Math.max(240, canvas.clientHeight || 460);
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(anchoCss * dpr);
      canvas.height = Math.round(altoCss * dpr);
      lienzoAcuarela.width = 0;
      lienzoAcuarela.height = 0;
      lienzoAcuarela = crearLienzoAcuarela(anchoCss * 0.45, altoCss * 0.45);
    };
    ajustarTamano();

    const ro = new ResizeObserver(ajustarTamano);
    ro.observe(canvas);

    // Estado interactivo de órbita 3D, respiración y apertura real por clic (física de resorte)
    const inicioMs = performance.now();
    let yawActual = 0.25;
    let pitchActual = -0.22;
    let yawArrastre = 0;
    let pitchArrastre = 0;
    let velYaw = 0;
    let velPitch = 0;
    let arrastrando = false;
    let movioArrastre = false;
    let ultX = 0;
    let ultY = 0;
    let abiertaObjetivo = 0; // 0 = capullo erguido, 1 = flor abierta revelando el corazón
    let aperturaActual = 0;
    let velApertura = 0;
    let ondaAnillo = 0;
    const particulas = crearParticulasIniciales();

    const alternarAperturaFlor = () => {
      abiertaObjetivo = abiertaObjetivo > 0.5 ? 0 : 1;
      const abriendo = abiertaObjetivo > 0.5;
      setEstaAbierta(abriendo);
      ondaAnillo = 0.01;
      velYaw += abriendo ? 0.036 : -0.024;
      for (const p of particulas) {
        p.impulsoR = (abriendo ? 0.42 : 0.18) + Math.random() * 0.45;
        p.impulsoY = (abriendo ? 0.28 : -0.1) + (Math.random() - 0.35) * 0.32;
      }
      if (abriendo) {
        reproducirSonidoFlorApertura(sonidoActivoRef.current);
      } else {
        reproducirSonidoFlorCierre(sonidoActivoRef.current);
      }
      alFlorecerRef.current?.();
    };

    const alPointerDown = (e: PointerEvent) => {
      arrastrando = true;
      movioArrastre = false;
      ultX = e.clientX;
      ultY = e.clientY;
      velYaw = 0;
      velPitch = 0;
      canvas.setPointerCapture(e.pointerId);
    };

    const alPointerMove = (e: PointerEvent) => {
      if (!arrastrando) return;
      const dx = e.clientX - ultX;
      const dy = e.clientY - ultY;
      if (Math.hypot(dx, dy) > 3) movioArrastre = true;
      ultX = e.clientX;
      ultY = e.clientY;
      yawArrastre += dx * 0.012;
      pitchArrastre += dy * 0.012;
      velYaw = dx * 0.0045;
      velPitch = dy * 0.0045;
    };

    const alPointerUp = (e: PointerEvent) => {
      if (!arrastrando) return;
      arrastrando = false;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* ignorar */
      }
      if (!movioArrastre) {
        alternarAperturaFlor();
      }
    };

    const alTecla = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        alternarAperturaFlor();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        yawArrastre -= 0.35;
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        yawArrastre += 0.35;
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        pitchArrastre -= 0.35;
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        pitchArrastre += 0.35;
      }
    };

    canvas.addEventListener("pointerdown", alPointerDown);
    canvas.addEventListener("pointermove", alPointerMove);
    canvas.addEventListener("pointerup", alPointerUp);
    canvas.addEventListener("pointercancel", alPointerUp);
    canvas.addEventListener("keydown", alTecla);

    // Paleta de acuarela botánica integrada a Iris (#0B0C0E + #D7FF3F + índigo/lavanda/aguamarina)
    const COL_ESTANDAR_BASE: [number, number, number] = [62, 54, 146];
    const COL_ESTANDAR_MEDIO: [number, number, number] = [124, 102, 222];
    const COL_ESTANDAR_PUNTA: [number, number, number] = [208, 198, 252];

    const COL_CAIDO_GARGANTA: [number, number, number] = [212, 246, 86];
    const COL_CAIDO_AGUA: [number, number, number] = [66, 148, 168];
    const COL_CAIDO_INDIGO: [number, number, number] = [78, 66, 174];
    const COL_CAIDO_BORDE: [number, number, number] = [164, 144, 242];

    const COL_TALLO_BASE: [number, number, number] = [44, 86, 78];
    const COL_TALLO_ALTO: [number, number, number] = [108, 148, 86];
    const COL_BARBA: [number, number, number] = [224, 255, 96];

    let rafId = 0;
    let tiempoPrev = performance.now();

    const dibujarCuadro = (ahoraMs: number) => {
      rafId = window.requestAnimationFrame(dibujarCuadro);
      if (document.hidden) {
        tiempoPrev = ahoraMs;
        return;
      }

      // 60 fps durante interacción/floración; ~30 fps en reposo para reducir presión de GC y RAM en WebView2.
      const enMovimientoActivo =
        arrastrando ||
        ondaAnillo > 0 ||
        Math.abs(velApertura) > 0.01 ||
        Math.abs(velYaw) > 0.002 ||
        Math.abs(velPitch) > 0.002 ||
        ahoraMs - inicioMs < 2200;
      if (!enMovimientoActivo && ahoraMs - tiempoPrev < 31) {
        return;
      }

      const dt = Math.min(0.05, (ahoraMs - tiempoPrev) / 1000);
      tiempoPrev = ahoraMs;
      const t = (ahoraMs - inicioMs) / 1000;

      // Entrada suave inicial (1.8s) + física de resorte real para abrir/cerrar la flor al hacer clic
      const floracion = reduceMotion ? 1 : suavizarCubica(t / 1.8);
      const respiro = reduceMotion ? 0 : Math.sin(t * 1.15) * 0.028;

      if (reduceMotion) {
        aperturaActual = abiertaObjetivo;
        velApertura = 0;
      } else {
        const fuerza = (abiertaObjetivo - aperturaActual) * 20.0;
        velApertura = (velApertura + fuerza * dt) * Math.exp(-4.8 * dt);
        aperturaActual = clamp(aperturaActual + velApertura * dt, -0.05, 1.18);
      }
      const ab = clamp(aperturaActual, 0, 1.16);

      if (ondaAnillo > 0) {
        ondaAnillo += dt * 0.9;
        if (ondaAnillo >= 1) ondaAnillo = 0;
      }

      // Órbita libre en horizontal y vertical guiada por arrastre + paralaje suave del puntero
      const mx = punteroRef.current.x;
      const my = punteroRef.current.y;
      if (!arrastrando) {
        yawArrastre += velYaw;
        pitchArrastre += velPitch;
        velYaw *= Math.pow(0.08, dt);
        velPitch *= Math.pow(0.08, dt);
      }

      const derivaLenta = reduceMotion ? 0 : t * 0.22;
      const yawObj = derivaLenta + yawArrastre + mx * 0.52;
      const pitchBase = lerp(-0.22, -0.44, clamp(ab, 0, 1)); // al abrirse inclina levemente para mostrar el corazón luminoso
      const pitchObj = pitchBase + pitchArrastre - my * 0.45;
      const factorSuave = 1 - Math.exp(-dt * 5.8);
      yawActual += (yawObj - yawActual) * factorSuave;
      pitchActual += (pitchObj - pitchActual) * factorSuave;
      const rollActual = mx * -0.09 + Math.sin(t * 0.7) * 0.024;

      // Dirección de la luz dinámica (sigue suavemente al ratón)
      const lxRaw = 0.42 + mx * 0.45;
      const lyRaw = 0.72 - my * 0.35;
      const lzRaw = 0.65;
      const lMag = Math.hypot(lxRaw, lyRaw, lzRaw) || 1;
      const luz = { x: lxRaw / lMag, y: lyRaw / lMag, z: lzRaw / lMag };

      const W = canvas.width;
      const H = canvas.height;
      const cx = W * 0.5;
      const cy = H * 0.52;
      const refTam = Math.min(W * 0.56, H * 0.96);
      const escala = refTam * 0.22 * (0.84 + floracion * 0.16 + ab * 0.05);
      const distCam = 6.2;

      ctx.clearRect(0, 0, W, H);

      // 1) Capa de acuarela atmosférica a pantalla completa con paralaje suave
      ctx.save();
      const parX = -mx * W * 0.024;
      const parY = -my * H * 0.024;
      const escalaAura = 0.88 + floracion * 0.12 + ab * 0.12;
      ctx.translate(W * 0.5 + parX, H * 0.5 + parY);
      ctx.scale(escalaAura, escalaAura);
      ctx.globalAlpha = clamp(0.76 + floracion * 0.18 + ab * 0.12, 0, 1);
      ctx.drawImage(lienzoAcuarela, -W * 0.5, -H * 0.5, W, H);
      ctx.restore();

      // Onda expansiva sutil de acuarela al hacer clic
      if (ondaAnillo > 0) {
        ctx.save();
        const rOnda = refTam * (0.12 + ondaAnillo * 0.44);
        ctx.strokeStyle = `rgba(215, 255, 63, ${(1 - ondaAnillo) * 0.32})`;
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.arc(cx, cy - H * 0.02, rOnda, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(156, 134, 240, ${(1 - ondaAnillo) * 0.26})`;
        ctx.lineWidth = 1.4 * dpr;
        ctx.beginPath();
        ctx.arc(cx, cy - H * 0.02, rOnda * 1.18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 2) Construcción de caras 3D de la Flor de Iris
      const caras: Cara3D[] = [];
      const agregarMalla = (
        filas: number,
        cols: number,
        evaluar: (u: number, v: number) => Vec3,
        colorar: (u: number, v: number) => {
          rgb: [number, number, number];
          alpha: number;
          borde: number;
          especular: number;
        },
        anguloSimetria: number,
      ) => {
        const rejilla: Vec3[][] = [];
        for (let i = 0; i <= filas; i++) {
          const u = i / filas;
          const fila: Vec3[] = [];
          for (let j = 0; j <= cols; j++) {
            const v = (j / cols) * 2 - 1;
            const local = evaluar(u, v);
            const sim = rotarYLocal(local.x, local.y, local.z, anguloSimetria);
            fila.push(rotarPunto(sim, yawActual, pitchActual, rollActual));
          }
          rejilla.push(fila);
        }

        for (let i = 0; i < filas; i++) {
          const uM = (i + 0.5) / filas;
          for (let j = 0; j < cols; j++) {
            const vM = ((j + 0.5) / cols) * 2 - 1;
            const p0 = rejilla[i]![j]!;
            const p1 = rejilla[i + 1]![j]!;
            const p2 = rejilla[i + 1]![j + 1]!;
            const p3 = rejilla[i]![j + 1]!;
            const normal = normalDeCara(p0, p1, p2);
            const zMedio = (p0.z + p1.z + p2.z + p3.z) * 0.25;
            const { rgb, alpha, borde, especular } = colorar(uM, vM);

            // Variación orgánica sutil tipo pigmento de acuarela
            const grano = Math.sin(i * 4.3 + j * 7.1 + anguloSimetria * 5) * 3.5;
            caras.push({
              puntos: [p0, p1, p2, p3],
              normal,
              zMedio,
              r: clamp(rgb[0] + grano, 0, 255),
              g: clamp(rgb[1] + grano * 0.85, 0, 255),
              b: clamp(rgb[2] + grano, 0, 255),
              a: alpha,
              bordeAlpha: borde,
              esVena: j === Math.floor(cols / 2) && i > 1 && i < filas - 1,
              brilloEspecular: especular,
            });
          }
        }
      };

      const aperturaFall = 0.2 + floracion * 0.72 + ab * 0.34 + respiro;
      const aperturaStd = 0.18 + suavizarCubica((t - 0.15) / 1.7) * 0.82 + respiro * 0.6;
      const despliegueCorona = ab; // 0 = cúpula cerrada, 1 = pétalos erguidos totalmente abiertos hacia afuera

      // 2a) Tallo elegante y 2 hojas lanceoladas (espadas características del lirio Iris)
      agregarMalla(
        8,
        3,
        (u, v) => {
          const y = -0.04 - u * 1.48;
          const radio = lerp(0.055, 0.042, u);
          const curvaX = Math.sin(u * 2.1) * 0.06;
          const ang = v * Math.PI * 0.55;
          return {
            x: curvaX + Math.sin(ang) * radio,
            y,
            z: Math.cos(ang) * radio,
          };
        },
        (u) => ({
          rgb: mezclarRGB(COL_TALLO_ALTO, COL_TALLO_BASE, u),
          alpha: 0.86,
          borde: 0.14,
          especular: 0.12,
        }),
        0,
      );

      for (let h = 0; h < 2; h++) {
        const angHoja = h === 0 ? 0.55 : 3.65;
        const escalaH = h === 0 ? 1.0 : 0.88;
        agregarMalla(
          9,
          3,
          (u, v) => {
            const ancho = Math.sin(Math.pow(u, 0.65) * Math.PI) * 0.19 * escalaH;
            const brisa = reduceMotion ? 0 : Math.sin(t * 1.3 + h * 2.1 + u * 2.2) * 0.03 * u;
            const r = 0.06 + Math.pow(u, 1.08) * 0.72 * escalaH + brisa;
            const y = -1.25 + u * 1.28 * escalaH - Math.pow(u, 2.3) * 0.22;
            const pliegue = Math.abs(v) * 0.045;
            return { x: v * ancho, y, z: r - pliegue };
          },
          (u, v) => {
            const base = mezclarRGB(COL_TALLO_BASE, COL_TALLO_ALTO, u * 0.85);
            const conBorde = mezclarRGB(base, [175, 220, 118], Math.abs(v) * 0.25);
            return { rgb: conBorde, alpha: 0.72, borde: 0.14, especular: 0.15 };
          },
          angHoja,
        );
      }

      // 2b) 3 Pétalos Caídos ("Falls" exteriores — cascada ancha y ondulada)
      for (let k = 0; k < 3; k++) {
        const ang = (k * Math.PI * 2) / 3 + Math.PI / 3;
        agregarMalla(
          13,
          6,
          (u, v) => {
            const vAbs = Math.abs(v);
            // Uña estrecha que se abre en lámina amplia y aterciopelada
            const perfilAncho =
              u < 0.18
                ? lerp(0.06, 0.22, u / 0.18)
                : Math.sin(Math.pow((u - 0.12) / 0.88, 0.72) * Math.PI) * 0.62;
            const brisa = reduceMotion ? 0 : Math.sin(t * 1.65 + k * 2.09 + u * 3.2) * 0.032 * u * u;
            const volante = Math.sin(u * 13.5 + k * 2.1) * vAbs * vAbs * 0.075 * u;

            // Trayectoria en cascada hacia afuera y luego arqueando hacia abajo
            const r = 0.07 + Math.sin(u * Math.PI * 0.66) * 1.18 * aperturaFall + u * 0.24 * aperturaFall;
            const yArco =
              Math.sin(u * Math.PI * 0.78) * 0.36 -
              Math.pow(u, 2.15) * 0.96 * aperturaFall +
              (1 - aperturaFall) * u * 0.92;
            const copa = -vAbs * vAbs * 0.15 * Math.sin(u * Math.PI);

            return {
              x: v * perfilAncho,
              y: yArco + copa + volante + brisa,
              z: r,
            };
          },
          (u, v) => {
            const vAbs = Math.abs(v);
            let rgb: [number, number, number];
            if (u < 0.34) {
              // Garganta luminosa lima-oro → aguamarina acuarela
              rgb = mezclarRGB(COL_CAIDO_GARGANTA, COL_CAIDO_AGUA, u / 0.34);
            } else if (u < 0.72) {
              rgb = mezclarRGB(COL_CAIDO_AGUA, COL_CAIDO_INDIGO, (u - 0.34) / 0.38);
            } else {
              rgb = mezclarRGB(COL_CAIDO_INDIGO, COL_CAIDO_BORDE, (u - 0.72) / 0.28);
            }
            // Borde translúcido lavanda-perla como borde de acuarela
            rgb = mezclarRGB(rgb, COL_ESTANDAR_PUNTA, vAbs * vAbs * 0.28);
            return {
              rgb,
              alpha: lerp(0.9, 0.72, u * 0.6 + vAbs * 0.4),
              borde: 0.17,
              especular: 0.34,
            };
          },
          ang,
        );

        // Barba luminosa de la flor Iris (cresta dorada-lima sobre cada Fall)
        agregarMalla(
          6,
          2,
          (u, v) => {
            const r = 0.12 + u * 0.56 * aperturaFall;
            const y = 0.12 + Math.sin(u * Math.PI * 0.85) * 0.18 - u * u * 0.14 * aperturaFall;
            const cresta = (1 - Math.abs(v)) * 0.065 * Math.sin(u * Math.PI);
            return {
              x: v * 0.065 * (1 - u * 0.35),
              y: y + cresta,
              z: r,
            };
          },
          (u) => ({
            rgb: mezclarRGB(COL_BARBA, [250, 255, 192], u * 0.45),
            alpha: 0.94,
            borde: 0.08,
            especular: 0.55,
          }),
          ang,
        );
      }

      // 2c) 3 Pétalos Erguidos ("Standards" interiores — pasan de cúpula cerrada a cáliz desplegado al hacer clic)
      const angBisagra = despliegueCorona * 0.92; // hasta ~53° hacia afuera en 3D
      const cosBis = Math.cos(angBisagra);
      const sinBis = Math.sin(angBisagra);

      for (let k = 0; k < 3; k++) {
        const ang = (k * Math.PI * 2) / 3;
        agregarMalla(
          13,
          6,
          (u, v) => {
            const vAbs = Math.abs(v);
            const perfilAncho =
              (u < 0.16
                ? lerp(0.05, 0.2, u / 0.16)
                : Math.sin(Math.pow((u - 0.08) / 0.92, 0.68) * Math.PI) * 0.53) *
              (1 + despliegueCorona * 0.14);
            const brisa = reduceMotion ? 0 : Math.sin(t * 1.45 + k * 2.09 + u * 2.6 + 1.1) * 0.026 * u;
            const volante = Math.sin(u * 12 + k * 1.7) * vAbs * vAbs * (0.06 + despliegueCorona * 0.04) * u;

            // Forma base en capullo
            const panza = Math.sin(u * Math.PI * 0.92) * 0.52 * aperturaStd;
            const zBase = 0.05 + panza - Math.pow(u, 2.3) * 0.3 * aperturaStd * (1 - despliegueCorona * 0.95);
            const yBase = Math.pow(u, 0.86) * 1.38 * (0.68 + aperturaStd * 0.32);
            const concavidad = -vAbs * vAbs * 0.15 * Math.sin(u * Math.PI) * (1 - despliegueCorona * 0.55);

            // Bisagra 3D desde la base del pétalo + curvatura grácil hacia afuera en las puntas
            const zRot = zBase * cosBis + yBase * sinBis + Math.pow(u, 2.2) * 0.24 * despliegueCorona;
            const yRot = 0.06 + yBase * cosBis - zBase * sinBis - Math.pow(u, 2.4) * 0.12 * despliegueCorona;

            return {
              x: v * perfilAncho + brisa,
              y: yRot + volante * 0.45,
              z: zRot + concavidad + volante,
            };
          },
          (u, v) => {
            const vAbs = Math.abs(v);
            let rgb =
              u < 0.52
                ? mezclarRGB(COL_ESTANDAR_BASE, COL_ESTANDAR_MEDIO, u / 0.52)
                : mezclarRGB(COL_ESTANDAR_MEDIO, COL_ESTANDAR_PUNTA, (u - 0.52) / 0.48);
            // Al abrirse, el corazón lima-oro ilumina la garganta interior de los pétalos
            if (u < 0.36) {
              const mezclaCorazon = (1 - u / 0.36) * (0.35 + despliegueCorona * 0.55);
              rgb = mezclarRGB(rgb, COL_CAIDO_GARGANTA, mezclaCorazon);
            }
            rgb = mezclarRGB(rgb, [238, 234, 255], vAbs * vAbs * 0.26);
            return {
              rgb,
              alpha: lerp(0.9, 0.72, u * 0.5 + vAbs * 0.42),
              borde: 0.15,
              especular: 0.42 + despliegueCorona * 0.12,
            };
          },
          ang,
        );
      }

      // 2d) Estambres internos y corazón luminoso (emergen al desplegar la flor)
      const factorCorazon = clamp(0.18 + despliegueCorona * 0.92, 0.15, 1.15);
      for (let s = 0; s < 6; s++) {
        const angEst = (s * Math.PI * 2) / 6 + Math.PI / 6;
        const largo = (s % 2 === 0 ? 0.68 : 0.52) * factorCorazon;
        const aperturaEst = (0.14 + despliegueCorona * 0.46) * (s % 2 === 0 ? 1 : 0.78);
        agregarMalla(
          6,
          2,
          (u, v) => {
            const grosor = u > 0.78 ? 0.055 : 0.022;
            const brisaEst = reduceMotion ? 0 : Math.sin(t * 2.2 + s * 1.4) * 0.018 * u;
            const r = 0.03 + Math.pow(u, 1.15) * aperturaEst + brisaEst;
            const y = 0.08 + u * largo - Math.pow(u, 2.4) * 0.08 * despliegueCorona;
            return { x: v * grosor, y, z: r };
          },
          (u) => ({
            rgb: u > 0.72 ? [246, 255, 168] : mezclarRGB([148, 212, 128], COL_BARBA, u),
            alpha: clamp(0.45 + despliegueCorona * 0.53, 0, 0.98),
            borde: 0.08,
            especular: 0.65,
          }),
          angEst,
        );
      }

      // 3) Partículas de polen en profundidad (separadas en fondo y frente)
      const polenProyectado = particulas.map((p) => {
        if (!reduceMotion) {
          p.angulo += p.velocidad * dt;
        }
        p.impulsoR *= Math.pow(0.18, dt);
        p.impulsoY *= Math.pow(0.18, dt);

        const rActual = p.radio + p.impulsoR + Math.sin(t * 0.8 + p.fase) * 0.08;
        const yActual = p.altura + p.impulsoY + Math.sin(t * 0.95 + p.fase) * 0.11;
        const pos3D = rotarPunto(
          { x: Math.cos(p.angulo) * rActual, y: yActual, z: Math.sin(p.angulo) * rActual },
          yawActual * 0.65,
          pitchActual * 0.65,
          rollActual * 0.5,
        );
        const persp = distCam / (distCam - pos3D.z);
        return {
          sx: cx + pos3D.x * escala * persp,
          sy: cy - pos3D.y * escala * persp,
          z: pos3D.z,
          radioPx: p.tamano * dpr * persp * (0.75 + floracion * 0.25),
          brillo: 0.42 + 0.42 * Math.sin(t * 2.1 + p.fase),
          tono: p.tono,
        };
      });

      const dibujarPolen = (frente: boolean) => {
        for (const pt of polenProyectado) {
          if (frente ? pt.z < 0 : pt.z >= 0) continue;
          const color =
            pt.tono === "lima"
              ? `rgba(215, 255, 63, ${pt.brillo * 0.85})`
              : pt.tono === "agua"
                ? `rgba(118, 220, 228, ${pt.brillo * 0.72})`
                : `rgba(186, 162, 255, ${pt.brillo * 0.76})`;
          const glow = ctx.createRadialGradient(pt.sx, pt.sy, 0, pt.sx, pt.sy, pt.radioPx * 3.4);
          glow.addColorStop(0, color);
          glow.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, pt.radioPx * 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
      };

      // Polen trasero
      dibujarPolen(false);

      // 4) Ordenamiento Z (Painter's Algorithm) y renderizado de acuarela 3D
      caras.sort((a, b) => a.zMedio - b.zMedio);

      // Destello cálido suave en el corazón de la flor (brilla más al abrirse)
      const corazon3D = rotarPunto({ x: 0, y: 0.28, z: 0 }, yawActual, pitchActual, rollActual);
      const perspCor = distCam / (distCam - corazon3D.z);
      const corX = cx + corazon3D.x * escala * perspCor;
      const corY = cy - corazon3D.y * escala * perspCor;
      const radioCor = escala * (0.68 + ab * 0.42);
      const haloCor = ctx.createRadialGradient(corX, corY, 0, corX, corY, radioCor);
      haloCor.addColorStop(0, `rgba(222, 255, 86, ${clamp(0.2 * floracion + ab * 0.36, 0, 0.72)})`);
      haloCor.addColorStop(0.5, `rgba(130, 108, 224, ${clamp(0.09 * floracion + ab * 0.14, 0, 0.3)})`);
      haloCor.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = haloCor;
      ctx.beginPath();
      ctx.arc(corX, corY, radioCor, 0, Math.PI * 2);
      ctx.fill();

      for (const cara of caras) {
        // Sombreado de doble cara con translucidez de pétalo (subsurface scattering)
        const dotLuz = cara.normal.x * luz.x + cara.normal.y * luz.y + cara.normal.z * luz.z;
        const difusa = Math.abs(dotLuz);
        const rim = Math.pow(1 - Math.abs(cara.normal.z), 2.1);
        const intensidad = 0.56 + difusa * 0.44 + rim * 0.26;
        const espec = Math.pow(difusa, 5) * cara.brilloEspecular * 58;

        const r = clamp(Math.round(cara.r * intensidad + espec), 0, 255);
        const g = clamp(Math.round(cara.g * intensidad + espec), 0, 255);
        const b = clamp(Math.round(cara.b * intensidad + espec * 1.08), 0, 255);

        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const p = cara.puntos[i]!;
          const persp = distCam / (distCam - p.z);
          const sx = cx + p.x * escala * persp;
          const sy = cy - p.y * escala * persp;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();

        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${cara.a})`;
        ctx.fill();

        // Trazo sutil de pigmento de acuarela (define pétalos y nervaduras delicadas)
        ctx.strokeStyle = cara.esVena
          ? `rgba(${clamp(r + 36, 0, 255)}, ${clamp(g + 38, 0, 255)}, ${clamp(b + 30, 0, 255)}, ${cara.bordeAlpha * 1.45})`
          : `rgba(${clamp(r - 18, 0, 255)}, ${clamp(g - 16, 0, 255)}, ${clamp(b + 12, 0, 255)}, ${cara.bordeAlpha})`;
        ctx.lineWidth = (cara.esVena ? 0.95 : 0.6) * dpr;
        ctx.stroke();
      }

      // Polen delantero
      dibujarPolen(true);
    };

    rafId = window.requestAnimationFrame(dibujarCuadro);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", alPointerDown);
      canvas.removeEventListener("pointermove", alPointerMove);
      canvas.removeEventListener("pointerup", alPointerUp);
      canvas.removeEventListener("pointercancel", alPointerUp);
      canvas.removeEventListener("keydown", alTecla);
      canvas.width = 0;
      canvas.height = 0;
      lienzoAcuarela.width = 0;
      lienzoAcuarela.height = 0;
    };
  }, [punteroRef]);

  return (
    <div className={estilos.contenedor}>
      <canvas
        ref={canvasRef}
        tabIndex={0}
        className={estilos.lienzo}
        role="button"
        aria-pressed={estaAbierta}
        aria-label={
          estaAbierta
            ? "Flor de Iris en 3D abierta. Pulsa Enter o Espacio para cerrarla en capullo, o flechas para girarla."
            : "Flor de Iris en 3D en capullo. Pulsa Enter o Espacio para abrir la flor, o flechas para girarla."
        }
      />
      <span className={estilos.pista} aria-hidden="true">
        {estaAbierta
          ? "Mueve o arrastra para girar · Clic para cerrar"
          : "Mueve o arrastra para girar · Clic para abrir la flor"}
      </span>
    </div>
  );
}
