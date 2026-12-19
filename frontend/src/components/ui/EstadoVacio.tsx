// Tarea 15 · spec frontend-app · tarjeta de estado vacío, cargando o con error: centrada en el área de contenido,
// con ícono, una frase y el botón de acción. Ocupa todo el ancho y el alto que sobra de la pantalla.
import type { ReactNode } from "react";
import { Icon, type NombreIcono } from "../icons/Icon";
import estilos from "./ui.module.css";

interface EstadoVacioProps {
  icono: NombreIcono;
  titulo: string;
  texto?: string;
  /** "error" usa el color de peligro y role="alert". */
  tono?: "normal" | "error";
  /** Botón o enlace de acción. */
  children?: ReactNode;
}

export function EstadoVacio({ icono, titulo, texto, tono = "normal", children }: EstadoVacioProps) {
  return (
    <section className={[estilos.vacio, tono === "error" ? estilos.vacioError : ""].join(" ")} role={tono === "error" ? "alert" : "status"}>
      <span className={estilos.vacioIcono}>
        <Icon nombre={icono} tamano={32} />
      </span>
      <h2 className={estilos.vacioTitulo}>{titulo}</h2>
      {texto ? <p className={estilos.vacioTexto}>{texto}</p> : null}
      {children ? <div className={estilos.vacioAccion}>{children}</div> : null}
    </section>
  );
}
