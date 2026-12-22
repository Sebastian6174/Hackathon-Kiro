// Tarea 5 · spec frontend-app · botón en forma de píldora con las 4 variantes del diseño.
import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { Icon, type NombreIcono } from "../icons/Icon";
import estilos from "./ui.module.css";

export type VarianteBoton = "acento" | "claro" | "fantasma" | "contorno";

interface BotonProps {
  variante?: VarianteBoton;
  icono?: NombreIcono;
  compacto?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  title?: string;
  ariaLabel?: string;
  "aria-label"?: string;
  onClick?: () => void;
  children: ReactNode;
}

export function Boton({
  variante = "claro",
  icono,
  compacto,
  disabled,
  type = "button",
  title,
  ariaLabel,
  "aria-label": ariaLabelProp,
  onClick,
  children,
}: BotonProps) {
  const clases = [estilos.boton, estilos[variante], compacto ? estilos.compacto : ""].join(" ");
  return (
    <motion.button
      type={type}
      className={clases}
      disabled={disabled}
      title={title}
      aria-label={ariaLabelProp ?? ariaLabel}
      onClick={onClick}
      whileHover={disabled ? undefined : { y: -1.5 }}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={{ type: "spring", stiffness: 500, damping: 30 }}
    >
      {icono ? <Icon nombre={icono} tamano={18} /> : null}
      {children}
    </motion.button>
  );
}
