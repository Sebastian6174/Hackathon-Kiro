// Tarea 8 · spec frontend-app · pantalla "4 · Atajos con gestos": lista de atajos, vista de pose en maniquí,
// eliminación de gestos, modo escucha y seguridad.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import {
  asociarAccion,
  eliminarGesto,
  historialAcciones,
  listarGestos,
  obtenerReferenciaGesto,
  reconocerGesto,
} from "../api/client";
import type { Gesto, RegistroHistorial, Secuencia } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { useSignCapture } from "../camera/useSignCapture";
import { CameraView } from "../components/camara/CameraView";
import { ManiquiPose } from "../components/camara/ManiquiPose";
import { Icon, type NombreIcono } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { TarjetaResultado } from "../components/playground/TarjetaResultado";
import { Boton } from "../components/ui/Boton";
import { Casilla } from "../components/ui/Casilla";
import { EstadoVacio } from "../components/ui/EstadoVacio";
import { CONFIANZA_MINIMA, TEXTO_MODO_ESCUCHA } from "../data/mock";
import { useCerrarAlExterior } from "../hooks/useCerrarAlExterior";
import { useEjecucion } from "../hooks/useEjecucion";
import { crearAdaptadorReal, ejecutarFlujo } from "../lib/ejecutorFlujo";
import {
  borrarAccionEscritorio,
  describirAccionEscritorio,
  ejecutarAccionEscritorio,
  encontrarAppInstalada,
  esAppEscritorio,
  listarAccionesEscritorio,
  listarAplicacionesWindows,
  type AccionEscritorio,
  type AppInstalada,
} from "../lib/escritorio";
import { NOMBRE_GESTO_AYUDA, descripcionAccion, mensajePlayground, pipelineAyuda } from "../lib/playground";
import { formatearDecimal } from "../lib/texto";
import { useAppState } from "../state/AppState";
import estilos from "./Atajos.module.css";

const OPCIONES_NUEVO: { nombre: string; descripcion: string; icono: NombreIcono; ruta: string }[] = [
  { nombre: "Acción simple", descripcion: "Mostrar texto, abrir páginas o ejecutar en escritorio", icono: "rayo", ruta: "/atajos/nuevo/navegador" },
  { nombre: "Flujo", descripcion: "Varios pasos unidos como nodos", icono: "flujos", ruta: "/flujos" },
];

export function Atajos() {
  const navegar = useNavigate();
  const { avisar, modoEscucha, alternarModoEscucha } = useAppState();
  const enEscritorio = esAppEscritorio();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [confirmarFlujo, setConfirmarFlujo] = useState(true);
  const [sostener, setSostener] = useState(true);
  const [confianza, setConfianza] = useState(Math.round(CONFIANZA_MINIMA * 100));
  const ancla = useRef<HTMLDivElement>(null);
  const [gestos, setGestos] = useState<Gesto[]>([]);
  const [accionesLocales, setAccionesLocales] = useState<Record<string, AccionEscritorio>>(() => listarAccionesEscritorio());
  const [appsWindows, setAppsWindows] = useState<AppInstalada[]>([]);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  const [mensajeError, setMensajeError] = useState("");
  const [recarga, setRecarga] = useState(0);
  const [registros, setRegistros] = useState<RegistroHistorial[]>([]);
  const [errorHistorial, setErrorHistorial] = useState("");
  const [recargaHistorial, setRecargaHistorial] = useState(0);

  // Eliminación y vista previa en maniquí.
  const [confirmandoBorrado, setConfirmandoBorrado] = useState<string | null>(null);
  const [borrandoId, setBorrandoId] = useState<string | null>(null);
  const [gestoPose, setGestoPose] = useState<Gesto | null>(null);
  const [secuenciaPose, setSecuenciaPose] = useState<Secuencia | null>(null);
  const [cargandoPose, setCargandoPose] = useState(false);
  const [errorPose, setErrorPose] = useState<string | null>(null);

  useEffect(() => {
    if (!enEscritorio) return;
    let vigente = true;
    listarAplicacionesWindows(false)
      .then((lista) => {
        if (vigente) setAppsWindows(lista);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [enEscritorio]);

  useEffect(() => {
    let vigente = true;
    setEstado("cargando");
    setAccionesLocales(listarAccionesEscritorio());
    listarGestos(usuarioActual())
      .then((r) => {
        if (!vigente) return;
        setGestos(r);
        setEstado("listo");
      })
      .catch((e: unknown) => {
        if (!vigente) return;
        setMensajeError(mensajePlayground(e, "No pudimos cargar tus atajos."));
        setEstado("error");
      });
    return () => {
      vigente = false;
    };
  }, [recarga]);

  useEffect(() => {
    let vigente = true;
    historialAcciones(usuarioActual(), 8)
      .then((r) => {
        if (!vigente) return;
        setRegistros(r);
        setErrorHistorial("");
      })
      .catch((e: unknown) => {
        if (vigente) setErrorHistorial(mensajePlayground(e, "No pudimos cargar el historial."));
      });
    return () => {
      vigente = false;
    };
  }, [recargaHistorial]);

  useEffect(() => {
    if (!gestoPose) {
      setSecuenciaPose(null);
      setErrorPose(null);
      return;
    }
    let vigente = true;
    setCargandoPose(true);
    setErrorPose(null);
    obtenerReferenciaGesto(gestoPose.id, usuarioActual())
      .then((sec) => {
        if (vigente) setSecuenciaPose(sec);
      })
      .catch((e: unknown) => {
        if (vigente) {
          setSecuenciaPose(null);
          setErrorPose(mensajePlayground(e, "Este gesto no tiene pose guardada todavía."));
        }
      })
      .finally(() => {
        if (vigente) setCargandoPose(false);
      });
    return () => {
      vigente = false;
    };
  }, [gestoPose]);

  const refrescarHistorial = useCallback(() => setRecargaHistorial((n) => n + 1), []);
  const ejecucion = useEjecucion(refrescarHistorial, avisar);
  const { porConfirmar, segundos, cancelar, resultado, cerrarResultado } = ejecucion;

  const probar = async (gesto: Gesto) => {
    const local = accionesLocales[gesto.id];
    if (local?.tipo === "flujo") {
      try {
        const res = await ejecutarFlujo(local.flujo, crearAdaptadorReal(avisar));
        avisar(`Flujo «${local.nombre}» ejecutado (${res.pasosEjecutados} nodos).`);
      } catch (e) {
        avisar(e instanceof Error ? e.message : "No se pudo ejecutar el flujo.");
      }
      return;
    }
    if (enEscritorio && local) {
      try {
        const msg = await ejecutarAccionEscritorio(local);
        avisar(msg);
      } catch (e) {
        avisar(e instanceof Error ? e.message : "No se pudo ejecutar la acción de escritorio.");
      }
      return;
    }
    if (!gesto.accion) return;
    void ejecucion.ejecutar({ id: gesto.id, nombre: gesto.nombre, accionId: gesto.accion.id });
  };

  const borrar = async (gesto: Gesto) => {
    setBorrandoId(gesto.id);
    try {
      await eliminarGesto(gesto.id, usuarioActual());
      borrarAccionEscritorio(gesto.id);
      setAccionesLocales(listarAccionesEscritorio());
      setGestos((previos) => previos.filter((g) => g.id !== gesto.id));
      if (gestoPose?.id === gesto.id) setGestoPose(null);
      setConfirmandoBorrado(null);
      avisar(`Gesto «${gesto.nombre}» eliminado.`);
    } catch (e) {
      avisar(mensajePlayground(e, "No se pudo eliminar el gesto."));
    } finally {
      setBorrandoId(null);
    }
  };

  const asignarDemoAyuda = async (gesto: Gesto) => {
    try {
      const url = import.meta.env.VITE_WEBHOOK_DEMO_URL;
      await asociarAccion(gesto.id, pipelineAyuda(typeof url === "string" ? url : undefined), usuarioActual());
      avisar("Demo AYUDA lista en este gesto.");
      setRecarga((n) => n + 1);
    } catch (e) {
      avisar(mensajePlayground(e, "No se pudo cargar la demo AYUDA."));
    }
  };

  // Modo escucha: cada segmento de la cámara se compara solo con los gestos del usuario.
  const captura = useSignCapture({
    modo: "pausa",
    pausaMs: 350,
    pausaQuietudMs: 420,
    maxDuracionMs: 3200,
    maxCuadrosSalida: 48,
  });
  const { onSegmento } = captura;
  const ajustes = useRef({ modoEscucha, confianza, ejecutar: ejecucion.ejecutar, accionesLocales, enEscritorio, avisar });
  ajustes.current = { modoEscucha, confianza, ejecutar: ejecucion.ejecutar, accionesLocales, enEscritorio, avisar };
  const [ultimaEscucha, setUltimaEscucha] = useState("");
  useEffect(
    () =>
      onSegmento((secuencia) => {
        if (!ajustes.current.modoEscucha) return;
        reconocerGesto(secuencia, usuarioActual())
          .then((r) => {
            const minima = Math.max(r.umbral, ajustes.current.confianza / 100);
            if (r.estado !== "coincidencia" || !r.gesto || r.gesto.confianza < minima) {
              setUltimaEscucha("No reconocí ningún atajo.");
              return;
            }
            const local = ajustes.current.accionesLocales[r.gesto.id];
            if (local?.tipo === "flujo") {
              setUltimaEscucha(`Reconocí «${r.gesto.nombre}» (${formatearDecimal(r.gesto.confianza)}).`);
              void ejecutarFlujo(local.flujo, crearAdaptadorReal(ajustes.current.avisar))
                .then((res) => ajustes.current.avisar(`Flujo «${local.nombre}» ejecutado (${res.pasosEjecutados} nodos).`))
                .catch((e: unknown) => ajustes.current.avisar(e instanceof Error ? e.message : "Error al ejecutar flujo."));
              return;
            }
            if (ajustes.current.enEscritorio && local) {
              setUltimaEscucha(`Reconocí «${r.gesto.nombre}» (${formatearDecimal(r.gesto.confianza)}).`);
              void ejecutarAccionEscritorio(local)
                .then((msg) => ajustes.current.avisar(msg))
                .catch((e: unknown) => ajustes.current.avisar(e instanceof Error ? e.message : "Error al ejecutar acción."));
              return;
            }
            if (!r.accion) {
              setUltimaEscucha(`Reconocí «${r.gesto.nombre}», pero no tiene acción.`);
              return;
            }
            setUltimaEscucha(`Reconocí «${r.gesto.nombre}» (${formatearDecimal(r.gesto.confianza)}).`);
            void ajustes.current.ejecutar({ id: r.gesto.id, nombre: r.gesto.nombre, accionId: r.accion.id });
          })
          .catch((e: unknown) => setUltimaEscucha(mensajePlayground(e, "No pudimos reconocer el gesto.")));
      }),
    [onSegmento],
  );
  useCerrarAlExterior(ancla, menuAbierto, () => setMenuAbierto(false));

  const abrir = (g: Gesto) => {
    const local = accionesLocales[g.id];
    if (local?.tipo === "flujo") {
      navegar("/flujos", { state: { gestoId: g.id } });
      return;
    }
    const tipoRuta = local?.tipo ?? (g.accion?.accion.tipo === "texto" ? "texto" : "navegador");
    navegar(`/atajos/nuevo/${tipoRuta}`, { state: { gesto: g.nombre, gestoId: g.id } });
  };

  const textoAccion = (g: Gesto): string => {
    const local = accionesLocales[g.id];
    if (local) return describirAccionEscritorio(local);
    return descripcionAccion(g.accion?.accion);
  };

  const iconoDeGesto = (g: Gesto): string | null => {
    const local = accionesLocales[g.id];
    if (local?.tipo !== "aplicacion") return null;
    if (local.icono) return local.icono;
    return encontrarAppInstalada(appsWindows, local.aplicacion, local.nombreApp)?.icono ?? null;
  };

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="Un gesto · una acción o un flujo"
        titulo="Atajos"
        acciones={
          <div className={estilos.menuAncla} ref={ancla}>
            <Boton variante="acento" onClick={() => setMenuAbierto((v) => !v)}>
              + Nuevo atajo
            </Boton>
            {menuAbierto ? (
              <div className={estilos.menu} role="menu">
                {OPCIONES_NUEVO.map((o) => (
                  <button
                    key={o.nombre}
                    type="button"
                    role="menuitem"
                    className={estilos.menuOpcion}
                    onClick={() => {
                      setMenuAbierto(false);
                      navegar(o.ruta);
                    }}
                  >
                    <span className={estilos.menuIcono}>
                      <Icon nombre={o.icono} tamano={18} />
                    </span>
                    <span className={estilos.menuTextos}>
                      <span className={estilos.menuNombre}>{o.nombre}</span>
                      <span className={estilos.menuDescripcion}>{o.descripcion}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        }
      />

      <div className={estilos.cuerpo}>
        <div className={estilos.lista}>
          {porConfirmar ? (
            <div className={estilos.confirmar} role="alertdialog" aria-live="assertive" aria-label="Confirmar acción">
              <span>
                {porConfirmar.mensaje} Se ejecuta «{porConfirmar.gesto.nombre}» en {segundos} s.
              </span>
              <Boton variante="contorno" compacto onClick={cancelar}>
                Cancelar
              </Boton>
            </div>
          ) : null}
          {resultado ? <TarjetaResultado datos={resultado} onCerrar={cerrarResultado} /> : null}
          {gestoPose ? (
            <div className={estilos.posePanel}>
              <div className={estilos.poseCabecera}>
                <p className="rotulo">Pose en maniquí · {gestoPose.nombre}</p>
                <button type="button" className={estilos.poseCerrar} onClick={() => setGestoPose(null)}>
                  Cerrar
                </button>
              </div>
              <ManiquiPose secuencia={secuenciaPose} cargando={cargandoPose} error={errorPose} />
            </div>
          ) : null}
          {estado === "cargando" ? <EstadoVacio icono="rayo" titulo="Cargando tus atajos…" /> : null}
          {estado === "error" ? (
            <EstadoVacio icono="rayo" tono="error" titulo={mensajeError}>
              <Boton variante="acento" onClick={() => setRecarga((n) => n + 1)}>
                Reintentar
              </Boton>
            </EstadoVacio>
          ) : null}
          {estado === "listo" && gestos.length === 0 ? (
            <EstadoVacio icono="rayo" titulo="Aún no tienes atajos" texto="Graba un gesto en Registrar seña (Gesto de atajo). Si lo llamas AYUDA, aquí podrás cargar la demo AYUDA con un botón.">
              <Boton variante="acento" onClick={() => navegar("/registrar")}>
                Registrar un gesto
              </Boton>
            </EstadoVacio>
          ) : null}
          {estado === "listo"
            ? gestos.map((g) => {
                const tieneAccion = Boolean(g.accion || accionesLocales[g.id]);
                const mostrandoPose = gestoPose?.id === g.id;
                const pidiendoBorrado = confirmandoBorrado === g.id;
                const iconoApp = iconoDeGesto(g);
                return (
                  <div key={g.id} className={estilos.fila}>
                    <button
                      type="button"
                      className={estilos.filaBoton}
                      aria-label={`${g.nombre}: ${textoAccion(g)}. Abrir`}
                      onClick={() => abrir(g)}
                    >
                      <span className={estilos.icono}>
                        {iconoApp ? (
                          <img src={iconoApp} alt="" className={estilos.iconoApp} />
                        ) : (
                          <Icon
                            nombre={
                              accionesLocales[g.id]?.tipo === "flujo" || g.accion?.accion.tipo === "pipeline"
                                ? "flujos"
                                : "mano"
                            }
                            tamano={26}
                          />
                        )}
                      </span>
                      <span className={estilos.textos}>
                        <span className={estilos.textoNombre}>{g.nombre}</span>
                        <span className={estilos.descripcion}>{textoAccion(g)}</span>
                      </span>
                    </button>

                    <div className={estilos.filaAcciones}>
                      <Boton
                        variante={mostrandoPose ? "acento" : "contorno"}
                        compacto
                        onClick={() => setGestoPose((actual) => (actual?.id === g.id ? null : g))}
                      >
                        {mostrandoPose ? "Ocultar pose" : "Ver pose"}
                      </Boton>

                      {tieneAccion ? (
                        <Boton variante="contorno" compacto disabled={ejecucion.ocupado} onClick={() => void probar(g)}>
                          Probar
                        </Boton>
                      ) : g.nombre.trim().toUpperCase() === NOMBRE_GESTO_AYUDA ? (
                        <Boton variante="contorno" compacto onClick={() => void asignarDemoAyuda(g)}>
                          Demo AYUDA
                        </Boton>
                      ) : null}

                      {pidiendoBorrado ? (
                        <div className={estilos.confirmarBorrado}>
                          <button
                            type="button"
                            className={estilos.borrarConfirmar}
                            disabled={borrandoId === g.id}
                            onClick={() => void borrar(g)}
                          >
                            {borrandoId === g.id ? "Borrando…" : "Sí, eliminar"}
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
                          className={estilos.borrarBoton}
                          aria-label={`Eliminar gesto ${g.nombre}`}
                          title="Eliminar gesto"
                          onClick={() => setConfirmandoBorrado(g.id)}
                        >
                          <Icon nombre="cerrar" tamano={15} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            : null}
          {estado === "listo" && gestos.length > 0 ? (
            <button
              type="button"
              className={estilos.anadir}
              onClick={() => navegar("/atajos/nuevo/navegador")}
            >
              <span className={estilos.anadirTexto}>+ Añadir atajo</span>
              <span className={estilos.anadirNota}>{enEscritorio ? "· app, páginas, teclado o texto" : "· texto o páginas"}</span>
            </button>
          ) : null}
        </div>

        <aside className={estilos.panel} aria-label="Ajustes de los atajos">
          <section className={estilos.seccion}>
            <p className="rotulo">Modo escucha</p>
            <button
              type="button"
              className={[estilos.estadoEscucha, modoEscucha ? "" : estilos.estadoEscuchaPausa].join(" ")}
              onClick={alternarModoEscucha}
              aria-pressed={modoEscucha}
              title={modoEscucha ? "Pulsa para pausar" : "Pulsa para activar"}
            >
              <span className={[estilos.puntoEstado, modoEscucha ? estilos.puntoEstadoActivo : ""].join(" ")} />
              {modoEscucha ? "Activo" : "En pausa"}
            </button>
            <p className={estilos.textoPanel}>{TEXTO_MODO_ESCUCHA}</p>
            {modoEscucha ? (
              <div className={estilos.camaraEscucha}>
                <CameraView
                  variante="traducir"
                  rotuloExtra="escuchando"
                  videoRef={captura.videoRef}
                  cuadroRef={captura.cuadroRef}
                  manosDetectadas={captura.manosDetectadas}
                  cargandoModelo={captura.cargando}
                />
              </div>
            ) : null}
            {modoEscucha && captura.error ? <p className={estilos.textoPanel} role="alert">{captura.error}</p> : null}
            {modoEscucha && ultimaEscucha ? <p className={estilos.textoPanel} aria-live="polite">{ultimaEscucha}</p> : null}
          </section>

          <section className={[estilos.seccion, estilos.seccionLinea].join(" ")}>
            <p className="rotulo">Seguridad</p>
            <div className={estilos.opcion}>
              <span>Confirmar antes de un flujo</span>
              <Casilla marcada={confirmarFlujo} onChange={setConfirmarFlujo} etiqueta="Confirmar antes de un flujo" />
            </div>
            <div className={estilos.opcion}>
              <span>Sostener el gesto 1 s</span>
              <Casilla marcada={sostener} onChange={setSostener} etiqueta="Sostener el gesto 1 segundo" />
            </div>
            <div className={estilos.confianza}>
              <div className={estilos.confianzaFila}>
                <label htmlFor="confianza-minima">Confianza mínima</label>
                <span className={estilos.confianzaValor}>{formatearDecimal(confianza / 100)}</span>
              </div>
              <input
                id="confianza-minima"
                className={estilos.rango}
                type="range"
                min={50}
                max={99}
                value={confianza}
                style={{ "--llenado": `${((confianza - 50) / 49) * 100}%` } as CSSProperties}
                onChange={(e) => setConfianza(Number(e.target.value))}
              />
            </div>
          </section>

          <section className={[estilos.seccion, estilos.seccionLinea].join(" ")}>
            <p className="rotulo">Últimas ejecuciones</p>
            {errorHistorial ? (
              <p className={estilos.textoPanel}>{errorHistorial}</p>
            ) : registros.length === 0 ? (
              <p className={estilos.textoPanel}>Todavía no se ha ejecutado ninguna acción.</p>
            ) : (
              <ul className={estilos.historial}>
                {registros.map((r) => (
                  <li key={r.id} className={estilos.registro}>
                    <span className={[estilos.registroEstado, r.estado === "fallida" ? estilos.registroFallo : ""].join(" ")}>
                      {r.estado}
                    </span>
                    <span className={estilos.registroNombre}>{r.gesto_nombre ?? r.tipo}</span>
                    <span className={estilos.registroDetalle}>{r.detalle}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
