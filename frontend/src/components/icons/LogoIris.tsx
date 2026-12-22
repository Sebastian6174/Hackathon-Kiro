// Logo minimalista SVG de la flor Iris (versión estática para barra/menú y animada para el splash de carga).
import estilos from "./LogoIris.module.css";

interface PropsLogoIris {
  tamano?: number;
  animado?: boolean;
  className?: string;
}

export function LogoIris({ tamano = 28, animado = false, className }: PropsLogoIris) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={[estilos.svg, animado ? estilos.animado : "", className ?? ""].join(" ")}
    >
      {/* Pétalo izquierdo */}
      <path
        className={estilos.petaloIzq}
        d="M32 52C20 48 11 38 11 26C17 24 25 29 30 39"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Pétalo derecho */}
      <path
        className={estilos.petaloDer}
        d="M32 52C44 48 53 38 53 26C47 24 39 29 34 39"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Pétalo central elevado (flor de iris) */}
      <path
        className={estilos.petaloCentro}
        d="M32 52C24 41 23 23 32 10C41 23 40 41 32 52Z"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Núcleo luminoso central (iris) */}
      <circle className={estilos.nucleo} cx="32" cy="32" r="3.8" fill="currentColor" />
      {/* Base del tallo */}
      <path
        className={estilos.tallo}
        d="M32 52V57"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
