// Tareas 8 y 15 · spec frontend-app · pantalla "3 · Biblioteca": señas reales del backend y gestos de atajo locales,
// con pestañas y búsqueda. Sin datos de ejemplo: si el backend no responde se muestra el error con «Reintentar».
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { eliminarSena, listarSenas, obtenerReferencia } from "../api/client";
import type { Secuencia, Sena } from "../api/types";
import { ManiquiPose } from "../components/camara/ManiquiPose";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { EstadoVacio } from "../components/ui/EstadoVacio";
import { Pestanas } from "../components/ui/Pestanas";
import { CATEGORIAS } from "../data/mock";
import { filtrarMosaicos, PESTANAS, resumenBiblioteca, textoResumen } from "../lib/biblioteca";
import { combinarMosaicos, esFalloDeConexion, mensajeDeError } from "../lib/senas";
import { useAppState } from "../state/AppState";
import type { PestanaBiblioteca } from "../types";
import estilos from "./Biblioteca.module.css";

type Carga = { estado: "cargando" } | { estado: "listo"; senas: Sena[] } | { estado: "error"; mensaje: string; conexion: boolean };

export function Biblioteca() {
  const navegar = useNavigate();
  const { mosaicos: locales, avisar } = useAppState();
  const [carga, setCarga] = useState<Carga>({ estado: "cargando" });
  const [pestana, setPestana] = useState<PestanaBiblioteca>("todas");
  const [consulta, setConsulta] = useState("");
  const [seleccionado, setSeleccionado] = useState<string | null>(null);
  const [confirmandoBorrado, setConfirmandoBorrado] = useState<string | null>(null);
  const [borrandoId, setBorrandoId] = useState<string | null>(null);
  const [referenciaSena, setReferenciaSena] = useState<Secuencia | null>(null);
  const [cargandoRef, setCargandoRef] = useState(false);
  const [errorRef, setErrorRef] = useState<string | null>(null);

  const borrarSena = async (id: string, glosa: string) => {
    setBorrandoId(id);
    try {
      await eliminarSena(id);
      setCarga((actual) =>
        actual.estado === "listo" ? { estado: "listo", senas: actual.senas.filter((s) => s.id !== id) } : actual,
      );
      if (seleccionado === id) setSeleccionado(null);
      setConfirmandoBorrado(null);
      avisar(`Seña «${glosa}» eliminada.`);
    } catch (e) {
      avisar(mensajeDeError(e, "No se pudo eliminar la seña."));
    } finally {
      setBorrandoId(null);
    }
  };

  const cargar = useCallback(async (): Promise<void> => {
    setCarga({ estado: "cargando" });
    try {
      const senas = await listarSenas();
      setCarga({ estado: "listo", senas });
    } catch (e) {
      setCarga({ estado: "error", mensaje: mensajeDeError(e, "No se pudo cargar la biblioteca."), conexion: esFalloDeConexion(e) });
    }
  }, []);

  useEffect(() => {
    let vigente = true;
    listarSenas().then(
      (senas) => {
        if (vigente) setCarga({ estado: "listo", senas });
      },
      (e: unknown) => {
        if (vigente) setCarga({ estado: "error", mensaje: mensajeDeError(e, "No se pudo cargar la biblioteca."), conexion: esFalloDeConexion(e) });
      },
    );
    return () => {
      vigente = false;
    };
  }, []);

  const senas = carga.estado === "listo" ? carga.senas : null;
  const mosaicos = useMemo(() => combinarMosaicos(senas ?? [], locales, CATEGORIAS), [senas, locales]);
  const visibles = useMemo(() => filtrarMosaicos(mosaicos, pestana, consulta), [mosaicos, pestana, consulta]);
  const resumen = useMemo(() => resumenBiblioteca(mosaicos), [mosaicos]);
  const mosaicoActivo = useMemo(() => mosaicos.find((m) => m.id === seleccionado) ?? null, [mosaicos, seleccionado]);

  useEffect(() => {
    if (!mosaicoActivo || mosaicoActivo.tipo === "atajo") {
      setReferenciaSena(null);
      setErrorRef(null);
      return;
    }
    let vigente = true;
    setCargandoRef(true);
    setErrorRef(null);
    obtenerReferencia(mosaicoActivo.id)
      .then((sec) => {
        if (vigente) setReferenciaSena(sec);
      })
      .catch((e: unknown) => {
        if (vigente) {
          setReferenciaSena(null);
          setErrorRef(mensajeDeError(e, "Esta seña no tiene vista previa disponible."));
        }
      })
      .finally(() => {
        if (vigente) setCargandoRef(false);
      });
    return () => {
      vigente = false;
    };
  }, [mosaicoActivo]);

  const botonNueva = (
    <Boton variante="acento" onClick={() => navegar("/registrar")}>
      + Nueva seña
    </Boton>
  );

  const rotulo =
    carga.estado === "listo" ? textoResumen(resumen) : carga.estado === "cargando" ? "Cargando señas…" : "No se pudo cargar";

  return (
    <div className={estilos.pagina}>
      <PageHeader rotulo={rotulo} titulo="Biblioteca" acciones={botonNueva} />

      {carga.estado === "cargando" ? (
        <EstadoVacio icono="biblioteca" titulo="Cargando la biblioteca…" texto="Pidiendo las señas al servidor." />
      ) : carga.estado === "error" ? (
        <EstadoVacio
          icono="biblioteca"
          tono="error"
          titulo={carga.conexion ? "No pudimos conectar con el servidor" : "No se pudo cargar la biblioteca"}
          texto={carga.mensaje}
        >
          <Boton variante="acento" icono="regrabar" onClick={() => void cargar()}>
            Reintentar
          </Boton>
        </EstadoVacio>
      ) : mosaicos.length === 0 ? (
        <EstadoVacio icono="mano" titulo="Aún no hay señas ni gestos" texto="Graba la primera seña con 5 muestras. Desde que la guardas, la app ya puede reconocerla.">
          {botonNueva}
        </EstadoVacio>
      ) : (
        <>
          <div className={estilos.filtros}>
            <Pestanas pestanas={PESTANAS} activa={pestana} onChange={setPestana} etiquetaGrupo="Filtrar la biblioteca" />
            <label className={estilos.buscar}>
              <Icon nombre="buscar" tamano={18} />
              <input
                className={estilos.buscarEntrada}
                type="search"
                value={consulta}
                placeholder="Buscar glosa o significado"
                aria-label="Buscar glosa o significado"
                onChange={(e) => setConsulta(e.target.value)}
              />
            </label>
          </div>

          {mosaicoActivo && mosaicoActivo.tipo !== "atajo" ? (
            <div className={estilos.poseCaja}>
              <div className={estilos.poseCabecera}>
                <p className="rotulo">Pose en maniquí · {mosaicoActivo.glosa}</p>
                <div className={estilos.poseAcciones}>
                  {confirmandoBorrado === mosaicoActivo.id ? (
                    <>
                      <button
                        type="button"
                        className={estilos.borrarConfirmar}
                        disabled={borrandoId === mosaicoActivo.id}
                        onClick={() => void borrarSena(mosaicoActivo.id, mosaicoActivo.glosa)}
                      >
                        {borrandoId === mosaicoActivo.id ? "Borrando…" : "Sí, eliminar"}
                      </button>
                      <button type="button" className={estilos.borrarCancelar} onClick={() => setConfirmandoBorrado(null)}>
                        No
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className={estilos.poseEliminar}
                      onClick={() => setConfirmandoBorrado(mosaicoActivo.id)}
                    >
                      Eliminar seña
                    </button>
                  )}
                  <button type="button" className={estilos.poseCerrar} onClick={() => setSeleccionado(null)}>
                    Cerrar
                  </button>
                </div>
              </div>
              <ManiquiPose secuencia={referenciaSena} cargando={cargandoRef} error={errorRef} />
            </div>
          ) : null}

          {visibles.length === 0 ? (
            <EstadoVacio
              icono="buscar"
              titulo="No hay resultados"
              texto={consulta ? "Ninguna seña coincide con tu búsqueda en este filtro." : "No hay nada en este filtro todavía."}
            />
          ) : (
            <div className={estilos.cuadricula}>
              {visibles.map((m) => {
                const activo = m.id === seleccionado;
                const clases = [estilos.mosaico, activo ? estilos.mosaicoActivo : ""].join(" ");
                const esSena = m.tipo !== "atajo";
                const pidiendoBorrado = confirmandoBorrado === m.id;
                return (
                  <div key={m.id} className={estilos.tarjeta}>
                    <button
                      type="button"
                      className={clases}
                      aria-pressed={activo}
                      onClick={() => setSeleccionado((prev) => (prev === m.id ? null : m.id))}
                    >
                      <Icon nombre={m.tipo === "atajo" ? "rayo" : "mano"} tamano={40} />
                      <span className={estilos.mosaicoTexto}>
                        <span className={estilos.glosa}>{m.glosa}</span>
                        <span className={estilos.subtitulo}>{m.subtitulo}</span>
                      </span>
                    </button>
                    {esSena ? (
                      pidiendoBorrado ? (
                        <div className={estilos.confirmarTarjeta}>
                          <button
                            type="button"
                            className={estilos.borrarConfirmar}
                            disabled={borrandoId === m.id}
                            onClick={() => void borrarSena(m.id, m.glosa)}
                          >
                            {borrandoId === m.id ? "…" : "Sí, eliminar"}
                          </button>
                          <button
                            type="button"
                            className={estilos.borrarCancelar}
                            onClick={() => setConfirmandoBorrado(null)}
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={[estilos.borrarTarjeta, activo ? estilos.borrarTarjetaActivo : ""].join(" ")}
                          aria-label={`Eliminar seña ${m.glosa}`}
                          title="Eliminar seña"
                          onClick={() => setConfirmandoBorrado(m.id)}
                        >
                          <Icon nombre="cerrar" tamano={14} />
                        </button>
                      )
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
