// Página dedicada al historial de ejecuciones recientes (accesible de forma discreta desde Atajos).
import { useEffect, useState } from "react";
import { historialAcciones } from "../api/client";
import type { RegistroHistorial } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { EstadoVacio } from "../components/ui/EstadoVacio";
import { listarActividadLocal, type EntradaActividadLocal } from "../lib/flujosGuardados";
import { mensajePlayground } from "../lib/playground";
import estilos from "./Atajos.module.css";

const CLAVE_ACTIVIDAD = "senas-vivas.actividad-local.v1";

export function HistorialAtajos() {
  const [actividadLocal, setActividadLocal] = useState<EntradaActividadLocal[]>(() => listarActividadLocal());
  const [registros, setRegistros] = useState<RegistroHistorial[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let vigente = true;
    historialAcciones(usuarioActual(), 30)
      .then((r) => {
        if (vigente) {
          setRegistros(r);
          setError("");
        }
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajePlayground(e, "No pudimos cargar el historial del servidor."));
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, []);

  const limpiarLocal = () => {
    try {
      window.localStorage.removeItem(CLAVE_ACTIVIDAD);
    } catch {
      /* ignorar */
    }
    setActividadLocal([]);
  };

  const total = actividadLocal.length + registros.length;

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="Atajos"
        volverA="/atajos"
        titulo="Últimas ejecuciones"
        acciones={
          actividadLocal.length > 0 ? (
            <Boton variante="fantasma" compacto onClick={limpiarLocal}>
              Limpiar local
            </Boton>
          ) : null
        }
      />

      {error && actividadLocal.length === 0 ? (
        <EstadoVacio icono="rayo" tono="error" titulo={error} />
      ) : !cargando && total === 0 ? (
        <EstadoVacio
          icono="rayo"
          titulo="Todavía no hay ejecuciones"
          texto="Cuando dispares un gesto, comando de voz o flujo, aparecerá registrado aquí."
        />
      ) : (
        <ul className={estilos.historialGrid}>
          {actividadLocal.map((a) => (
            <li key={a.id} className={estilos.registroTarjeta}>
              <div className={estilos.registroCabecera}>
                <span className={[estilos.registroEstado, a.estado === "fallida" ? estilos.registroFallo : ""].join(" ")}>
                  {a.estado}
                </span>
                <span className={estilos.registroHora}>{a.hora}</span>
              </div>
              <span className={estilos.registroNombre}>{a.nombre}</span>
              <span className={estilos.registroDetalle}>{a.detalle}</span>
            </li>
          ))}
          {registros.map((r) => (
            <li key={r.id} className={estilos.registroTarjeta}>
              <div className={estilos.registroCabecera}>
                <span className={[estilos.registroEstado, r.estado === "fallida" ? estilos.registroFallo : ""].join(" ")}>
                  {r.estado}
                </span>
              </div>
              <span className={estilos.registroNombre}>{r.gesto_nombre ?? r.tipo}</span>
              <span className={estilos.registroDetalle}>{r.detalle}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
