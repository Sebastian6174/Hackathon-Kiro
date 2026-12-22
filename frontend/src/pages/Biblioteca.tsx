// Pantalla «Biblioteca»: señas reales del backend, gestos de atajo y comandos de voz locales, con pestañas y búsqueda.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import {
  eliminarComandoVoz,
  listarComandosVoz,
  reproducirComandoVoz,
  type ComandoVoz,
} from "../lib/comandosVoz";
import { combinarMosaicos, esFalloDeConexion, mensajeDeError } from "../lib/senas";
import { normalizar } from "../lib/texto";
import { useAppState } from "../state/AppState";
import type { PestanaBiblioteca } from "../types";
import estilos from "./Biblioteca.module.css";

type Carga = { estado: "cargando" } | { estado: "listo"; senas: Sena[] } | { estado: "error"; mensaje: string; conexion: boolean };
type PestanaVista = PestanaBiblioteca | "voces";

const PESTANAS_VISTA: { id: PestanaVista; nombre: string }[] = [
  ...PESTANAS,
  { id: "voces", nombre: "Voces" },
];

export function Biblioteca() {
  const navegar = useNavigate();
  const { mosaicos: locales, avisar } = useAppState();
  const [carga, setCarga] = useState<Carga>({ estado: "cargando" });
  const [comandosVoz, setComandosVoz] = useState<ComandoVoz[]>(() => listarComandosVoz());
  const [pestana, setPestana] = useState<PestanaVista>("todas");
  const [consulta, setConsulta] = useState("");
  const [seleccionado, setSeleccionado] = useState<string | null>(null);
  const [reproduciendoVozId, setReproduciendoVozId] = useState<string | null>(null);
  const [confirmandoBorrado, setConfirmandoBorrado] = useState<string | null>(null);
  const [borrandoId, setBorrandoId] = useState<string | null>(null);
  const [referenciaSena, setReferenciaSena] = useState<Secuencia | null>(null);
  const [cargandoRef, setCargandoRef] = useState(false);
  const [errorRef, setErrorRef] = useState<string | null>(null);
  const detenerAudioRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      detenerAudioRef.current?.();
      detenerAudioRef.current = null;
    };
  }, []);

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

  const borrarVoz = (cmd: ComandoVoz) => {
    if (reproduciendoVozId === cmd.id) {
      detenerAudioRef.current?.();
      detenerAudioRef.current = null;
      setReproduciendoVozId(null);
    }
    eliminarComandoVoz(cmd.id);
    setComandosVoz((prev) => prev.filter((c) => c.id !== cmd.id));
    setConfirmandoBorrado(null);
    avisar(`Comando de voz «${cmd.nombre}» eliminado.`);
  };

  const alternarOirVoz = (cmd: ComandoVoz) => {
    if (reproduciendoVozId === cmd.id) {
      detenerAudioRef.current?.();
      detenerAudioRef.current = null;
      setReproduciendoVozId(null);
      return;
    }
    detenerAudioRef.current?.();
    setReproduciendoVozId(cmd.id);
    detenerAudioRef.current = reproducirComandoVoz(cmd, () => {
      detenerAudioRef.current = null;
      setReproduciendoVozId(null);
    });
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
    setComandosVoz(listarComandosVoz());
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
  const visiblesMosaicos = useMemo(
    () => (pestana === "voces" ? [] : filtrarMosaicos(mosaicos, pestana, consulta)),
    [mosaicos, pestana, consulta],
  );
  const visiblesVoces = useMemo(() => {
    if (pestana !== "todas" && pestana !== "voces") return [];
    const buscado = normalizar(consulta);
    if (!buscado) return comandosVoz;
    return comandosVoz.filter(
      (c) => normalizar(c.nombre).includes(buscado) || normalizar(c.frase).includes(buscado),
    );
  }, [comandosVoz, pestana, consulta]);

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
      + Nueva seña o voz
    </Boton>
  );

  const rotulo = (() => {
    if (carga.estado === "cargando") return "Cargando señas…";
    if (carga.estado === "error") return "No se pudo cargar";
    const base = textoResumen(resumen);
    if (comandosVoz.length === 0) return base;
    return `${base} · ${comandosVoz.length} ${comandosVoz.length === 1 ? "voz" : "voces"}`;
  })();

  const hayElementosTotales = mosaicos.length > 0 || comandosVoz.length > 0;
  const hayVisibles = visiblesMosaicos.length > 0 || visiblesVoces.length > 0;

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
      ) : !hayElementosTotales ? (
        <EstadoVacio
          icono="mano"
          titulo="Aún no hay señas, gestos ni voces"
          texto="Graba tu primera seña o comando de voz en Registrar seña para empezar a usarlos."
        >
          {botonNueva}
        </EstadoVacio>
      ) : (
        <>
          <div className={estilos.filtros}>
            <Pestanas
              pestanas={PESTANAS_VISTA}
              activa={pestana}
              onChange={setPestana}
              etiquetaGrupo="Filtrar la biblioteca"
            />
            <label className={estilos.buscar}>
              <Icon nombre="buscar" tamano={18} />
              <input
                className={estilos.buscarEntrada}
                type="search"
                value={consulta}
                placeholder="Buscar seña, gesto o voz"
                aria-label="Buscar seña, gesto o voz"
                onChange={(e) => setConsulta(e.target.value)}
              />
            </label>
          </div>

          {mosaicoActivo && mosaicoActivo.tipo !== "atajo" && pestana !== "voces" ? (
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

          {!hayVisibles ? (
            <EstadoVacio
              icono="buscar"
              titulo="No hay resultados"
              texto={consulta ? "Ningún elemento coincide con tu búsqueda en este filtro." : "No hay nada en este filtro todavía."}
            />
          ) : (
            <div className={estilos.cuadricula}>
              {visiblesMosaicos.map((m) => {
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
                      aria-label={
                        m.tipo === "atajo"
                          ? `Gesto de atajo ${m.glosa}: ${m.subtitulo}`
                          : `Seña ${m.glosa}, categoría ${m.subtitulo}. Pulsa para ver la pose en maniquí.`
                      }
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

              {visiblesVoces.map((cmd) => {
                const sonando = reproduciendoVozId === cmd.id;
                const pidiendoBorrado = confirmandoBorrado === cmd.id;
                return (
                  <div key={cmd.id} className={estilos.tarjeta}>
                    <button
                      type="button"
                      className={[estilos.mosaico, sonando ? estilos.mosaicoActivo : ""].join(" ")}
                      aria-pressed={sonando}
                      aria-label={
                        sonando
                          ? `Detener reproducción del comando de voz ${cmd.nombre}`
                          : `Comando de voz ${cmd.nombre}, frase ${cmd.frase}. Pulsa para oír.`
                      }
                      onClick={() => alternarOirVoz(cmd)}
                      title={sonando ? "Detener reproducción" : "Clic para oír el comando de voz"}
                    >
                      <Icon nombre="microfono" tamano={38} />
                      <span className={estilos.mosaicoTexto}>
                        <span className={estilos.glosa}>{cmd.nombre}</span>
                        <span className={estilos.subtitulo}>
                          {sonando ? "Reproduciendo…" : `«${cmd.frase}»`}
                        </span>
                      </span>
                    </button>
                    {pidiendoBorrado ? (
                      <div className={estilos.confirmarTarjeta}>
                        <button
                          type="button"
                          className={estilos.borrarConfirmar}
                          onClick={() => borrarVoz(cmd)}
                        >
                          Sí, eliminar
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
                        className={[estilos.borrarTarjeta, sonando ? estilos.borrarTarjetaActivo : ""].join(" ")}
                        aria-label={`Eliminar comando de voz ${cmd.nombre}`}
                        title="Eliminar comando de voz"
                        onClick={() => setConfirmandoBorrado(cmd.id)}
                      >
                        <Icon nombre="cerrar" tamano={14} />
                      </button>
                    )}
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
