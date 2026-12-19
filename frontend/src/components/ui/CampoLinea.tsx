// Tarea 7 · spec frontend-app · campo de texto con línea inferior (Glosa, Significa, Abrir con…, URL).
import { useId, type ReactNode } from "react";
import estilos from "./ui.module.css";

interface CampoLineaProps {
  etiqueta: string;
  valor: string;
  onChange: (valor: string) => void;
  /** "glosa" usa el tipo grande en mayúsculas del diseño. */
  variante?: "normal" | "glosa";
  placeholder?: string;
  derecha?: ReactNode;
  /** Oculta la etiqueta visible pero la deja para lectores de pantalla. */
  etiquetaOculta?: boolean;
  /** Campo con caja (borde y fondo) en lugar de línea inferior. */
  caja?: boolean;
}

export function CampoLinea({
  etiqueta,
  valor,
  onChange,
  variante = "normal",
  placeholder,
  derecha,
  etiquetaOculta,
  caja,
}: CampoLineaProps) {
  const id = useId();
  return (
    <div className={estilos.campo}>
      <label htmlFor={id} className={etiquetaOculta ? "solo-lectores" : estilos.etiqueta}>
        {etiqueta}
      </label>
      <div className={[estilos.campoEntrada, variante === "glosa" ? estilos.campoGrande : "", caja ? estilos.campoCaja : ""].join(" ")}>
        <input
          id={id}
          className={[estilos.entrada, variante === "glosa" ? estilos.entradaGlosa : ""].join(" ")}
          value={valor}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        {derecha}
      </div>
    </div>
  );
}

