// Tarea 5 · spec frontend-app · cabecera de pantalla: rótulo superior + título grande + acciones a la derecha.
import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { Icon } from "../icons/Icon";
import estilos from "./layout.module.css";

interface PageHeaderProps {
  /** Texto pequeño sobre el título. */
  rotulo: string;
  titulo: string;
  /** Si se indica, el rótulo es un enlace de regreso (ej. "← Atajos"). */
  volverA?: string;
  acciones?: ReactNode;
}

export function PageHeader({ rotulo, titulo, volverA, acciones }: PageHeaderProps) {
  return (
    <header className={estilos.cabecera}>
      <div className={estilos.encabezado}>
        {volverA ? (
          <Link to={volverA} className={["rotulo", estilos.volver].join(" ")}>
            <Icon nombre="flechaIzq" tamano={14} />
            {rotulo.replace(/^←\s*/, "")}
          </Link>
        ) : (
          <p className="rotulo">{rotulo}</p>
        )}
        <h1 className={estilos.titulo}>{titulo}</h1>
      </div>
      {acciones ? <div className={estilos.acciones}>{acciones}</div> : null}
    </header>
  );
}
