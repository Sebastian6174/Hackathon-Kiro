// Tarea 3.2 · spec frontend-app · esqueleto de ejemplo del diseño (se muestra mientras la cámara está apagada).
// Los trazos salen de los SVG exportados de Figma (assets/figma/esqueleto-*.svg).
import { motion } from "framer-motion";

const CUERPO_TRADUCIR = [
  "M99.9829 70.7162V161.066",
  "M30.4829 115.891H169.483",
  "M30.4829 115.891L2.68287 192.341L44.3829 157.591",
  "M169.483 115.891L193.808 74.1912L179.908 32.4912",
  "M179.908 32.4912L169.483 8.16625",
  "M179.908 32.4912V1.21625",
  "M179.908 32.4913L190.333 2.95375",
  "M179.908 32.4912L200.758 9.90375",
  "M179.908 32.4912L162.533 29.0162",
  "M124.308 46.3912C124.308 59.8256 113.417 70.7162 99.9829 70.7162C86.5485 70.7162 75.6579 59.8256 75.6579 46.3912C75.6579 32.9569 86.5485 22.0662 99.9829 22.0662C113.417 22.0662 124.308 32.9569 124.308 46.3912Z",
];

const PUNTOS_TRADUCIR: [number, number][] = [
  [31.6225, 87.2225],
  [170.622, 87.2225],
  [3.8225, 163.673],
  [45.5225, 128.923],
  [194.947, 45.5225],
  [181.048, 3.8225],
];

const CUERPO_REGISTRAR = [
  "M88.7044 49.8662V140.216",
  "M19.2044 95.0412H158.204",
  "M19.2044 95.0412L1.82945 157.591L71.3294 129.791",
  "M158.204 95.0412L175.579 157.591L106.079 129.791",
  "M113.029 25.5412C113.029 38.9756 102.139 49.8662 88.7044 49.8662C75.2701 49.8662 64.3794 38.9756 64.3794 25.5412C64.3794 12.1069 75.2701 1.21625 88.7044 1.21625C102.139 1.21625 113.029 12.1069 113.029 25.5412Z",
];

interface EsqueletoSvgProps {
  variante: "traducir" | "registrar";
}

export function EsqueletoSvg({ variante }: EsqueletoSvgProps) {
  const esTraducir = variante === "traducir";
  const trazos = esTraducir ? CUERPO_TRADUCIR : CUERPO_REGISTRAR;
  const color = esTraducir ? "#D4FF3A" : "#3F3F46";
  const traslado = esTraducir ? "translate(178.03 30.31)" : "translate(189.33 51.15)";

  return (
    <svg
      viewBox="0 0 556 348"
      preserveAspectRatio="xMidYMid meet"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      aria-hidden="true"
    >
      <g transform={traslado} opacity={esTraducir ? 0.9 : 1}>
        {trazos.map((d, i) => (
          <motion.path
            key={d}
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={2.4325}
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.9, delay: i * 0.05, ease: "easeOut" }}
          />
        ))}
      </g>
      {esTraducir ? (
        <g transform="translate(176.86 58.99)">
          {PUNTOS_TRADUCIR.map(([cx, cy], i) => (
            <motion.circle
              key={`${cx}-${cy}`}
              cx={cx}
              cy={cy}
              r={3.8225}
              fill="#fff"
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", stiffness: 400, damping: 16, delay: 0.5 + i * 0.06 }}
              style={{ transformBox: "fill-box", transformOrigin: "center" }}
            />
          ))}
        </g>
      ) : null}
    </svg>
  );
}
