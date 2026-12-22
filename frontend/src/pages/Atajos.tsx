// Pantalla "4 · Atajos": interfaz limpia con 3 botones compactos por registro (Oír/Ver pose, Editar, Eliminar),
// modo escucha (Cámara + Micrófono Vosk offline) y acceso discreto al historial en /atajos/historial.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  asociarAccion,
  ejecutarPeticionApi,
  eliminarGesto,
  listarGestos,
  obtenerReferenciaGesto,
  reconocerGesto,
} from "../api/client";
import type { Gesto, Secuencia } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { useSignCapture } from "../camera/useSignCapture";
import { CameraView } from "../components/camara/CameraView";
import { ManiquiPose } from "../components/camara/ManiquiPose";
import { Icon, type NombreIcono } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { TarjetaResultado } from "../components/playground/TarjetaResultado";
import { Boton } from "../components/ui/Boton";
import { EstadoVacio } from "../components/ui/EstadoVacio";
import { Interruptor } from "../components/ui/Interruptor";
import { CONFIANZA_MINIMA, TEXTO_MODO_ESCUCHA } from "../data/mock";
import { useCerrarAlExterior } from "../hooks/useCerrarAlExterior";
import { useEjecucion } from "../hooks/useEjecucion";
import {
  eliminarComandoVoz,
  listarComandosVoz,
  reproducirComandoVoz,
  type ComandoVoz,
} from "../lib/comandosVoz";
import { crearAdaptadorReal, ejecutarFlujo } from "../lib/ejecutorFlujo";
import {
  borrarAccionEscritorio,
  confirmarFlotanteEscritorio,
  describirAccionEscritorio,
  ejecutarAccionEscritorio,
  encontrarAppInstalada,
  esAppEscritorio,
  listarAccionesEscritorio,
  listarAplicacionesWindows,
  mostrarTextoFlotanteEscritorio,
  parsearCabecerasApi,
  type AccionEscritorio,
  type AppInstalada,
} from "../lib/escritorio";
import { registrarActividadLocal } from "../lib/flujosGuardados";
import { NOMBRE_GESTO_AYUDA, descripcionAccion, mensajePlayground, pipelineAyuda } from "../lib/playground";
import { formatearDecimal } from "../lib/texto";
import { hablar } from "../speech/speak";
import { useAppState } from "../state/AppState";
import estilos from "./Atajos.module.css";

const OPCIONES_NUEVO: { nombre: string; descripcion: string; icono: NombreIcono; ruta: string }[] = [
  { nombre: "Acción o flujo asignado", descripcion: "Configurar un gesto o comando de voz", icono: "rayo", ruta: "/atajos/nuevo/aplicacion" },
  { nombre: "Crear flujo visual", descripcion: "Armar varios pasos unidos como nodos", icono: "flujos", ruta: "/flujos" },
];

export function Atajos() {
  const navegar = useNavigate();
  const {
    avisar,
    modoEscucha,
    alternarModoEscucha,
    escuchaVoz,
    setEscuchaVoz,
    filtrarRuido,
    alternarFiltrarRuido,
    nivelFiltroRuido,
    setNivelFiltroRuido,
    filtrosCamara,
    nivelMicro,
    parcialVoz,
    ultimaVoz,
    silenciarVozPor,
  } = useAppState();
  const enEscritorio = esAppEscritorio();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const ancla = useRef<HTMLDivElement>(null);
  const [gestos, setGestos] = useState<Gesto[]>([]);
  const [comandosVoz, setComandosVoz] = useState<ComandoVoz[]>(() => listarComandosVoz());
  const [accionesLocales, setAccionesLocales] = useState<Record<string, AccionEscritorio>>(() => listarAccionesEscritorio());
  const [appsWindows, setAppsWindows] = useState<AppInstalada[]>([]);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  const [mensajeError, setMensajeError] = useState("");
  const [recarga, setRecarga] = useState(0);

  // Eliminación, vista previa en maniquí y confirmación.
  const [confirmandoBorrado, setConfirmandoBorrado] = useState<string | null>(null);
  const [borrandoId, setBorrandoId] = useState<string | null>(null);
  const [gestoPose, setGestoPose] = useState<Gesto | null>(null);
  const [secuenciaPose, setSecuenciaPose] = useState<Secuencia | null>(null);
  const [cargandoPose, setCargandoPose] = useState(false);
  const [errorPose, setErrorPose] = useState<string | null>(null);
  const [oyendoId, setOyendoId] = useState<string | null>(null);
  const detenerAudioRef = useRef<(() => void) | null>(null);

  // Confirmación en navegador cuando no está en la app de escritorio (en Windows usa overlay flotante TopMost).
  const [accionPendiente, setAccionPendiente] = useState<{
    id: string;
    nombre: string;
    accion: AccionEscritorio;
    segundos: number;
  } | null>(null);

  useEffect(
    () => () => {
      detenerAudioRef.current?.();
    },
    [],
  );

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
    setComandosVoz(listarComandosVoz());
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

  const ejecucion = useEjecucion(() => undefined, avisar);
  const { porConfirmar, segundos, cancelar, resultado, cerrarResultado } = ejecucion;

  const correrAccionDirecta = useCallback(
    async (local: AccionEscritorio): Promise<void> => {
      if (local.tipo === "flujo") {
        const res = await ejecutarFlujo(local.flujo, crearAdaptadorReal(avisar));
        registrarActividadLocal({
          estado: "ejecutada",
          nombre: local.nombre,
          detalle: `Flujo ejecutado (${res.pasosEjecutados} nodos)`,
        });
        avisar(`Flujo «${local.nombre}» ejecutado (${res.pasosEjecutados} nodos).`);
        return;
      }
      if (local.tipo === "texto") {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(local.texto).catch(() => undefined);
        }
        if (enEscritorio) {
          void mostrarTextoFlotanteEscritorio("Señas Vivas · Texto", local.texto, 4500);
        }
        registrarActividadLocal({ estado: "ejecutada", nombre: "Texto", detalle: local.texto });
        avisar(`Texto: «${local.texto}»`);
        void hablar(local.texto);
        return;
      }
      if (local.tipo === "api") {
        const res = await ejecutarPeticionApi({
          url: local.url,
          metodo: local.metodo,
          cabeceras: parsearCabecerasApi(local.cabeceras),
          cuerpo: local.cuerpo,
          extraer: local.extraer,
        });
        const contenido = (res.extraido || res.texto || "").trim();
        if (!res.ok) {
          throw new Error(`API ${local.metodo} respondió ${res.estado || "sin conexión"}: ${contenido.slice(0, 140)}`);
        }
        const resumen = contenido ? contenido.slice(0, 220) : `API ${local.metodo} OK (${res.estado})`;
        if (enEscritorio && local.mostrarRespuesta) {
          void mostrarTextoFlotanteEscritorio(`API · ${local.metodo} (${res.estado})`, resumen, 5000);
        }
        registrarActividadLocal({
          estado: "ejecutada",
          nombre: `API ${local.metodo}`,
          detalle: resumen,
        });
        avisar(resumen);
        return;
      }
      if (local.tipo === "navegador" && !enEscritorio) {
        for (const u of local.urls) window.open(u, "_blank", "noopener,noreferrer");
        registrarActividadLocal({
          estado: "ejecutada",
          nombre: "Navegador",
          detalle: `Abiertas ${local.urls.length} página(s)`,
        });
        avisar(`Abriendo ${local.urls.length} página(s)…`);
        return;
      }
      const msg = await ejecutarAccionEscritorio(local);
      registrarActividadLocal({
        estado: "ejecutada",
        nombre: describirAccionEscritorio(local),
        detalle: msg,
      });
      avisar(msg);
    },
    [avisar, enEscritorio],
  );

  // Cuenta regresiva en navegador cuando un atajo requiere confirmación.
  useEffect(() => {
    if (!accionPendiente) return;
    if (accionPendiente.segundos <= 0) {
      const actual = accionPendiente;
      setAccionPendiente(null);
      void correrAccionDirecta(actual.accion).catch((e: unknown) =>
        avisar(e instanceof Error ? e.message : "Error al ejecutar atajo."),
      );
      return;
    }
    const t = window.setTimeout(() => {
      setAccionPendiente((prev) => (prev ? { ...prev, segundos: prev.segundos - 1 } : null));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [accionPendiente, correrAccionDirecta, avisar]);

  const ejecutarLocal = useCallback(
    async (id: string, nombreDisparador: string, local: AccionEscritorio): Promise<void> => {
      const requiereConfirmar = local.seguridad?.confirmar ?? (local.tipo === "flujo");
      if (requiereConfirmar) {
        const titulo = local.tipo === "flujo" ? "Confirmar flujo" : "Confirmar atajo";
        const detalle = `¿Ejecutar «${local.tipo === "flujo" ? local.nombre : nombreDisparador}»?`;
        if (enEscritorio) {
          const ok = await confirmarFlotanteEscritorio(titulo, detalle, 4);
          if (!ok) {
            avisar(`Ejecución de «${nombreDisparador}» cancelada.`);
            return;
          }
          await correrAccionDirecta(local);
          return;
        }
        setAccionPendiente({ id, nombre: nombreDisparador, accion: local, segundos: 3 });
        return;
      }
      await correrAccionDirecta(local);
    },
    [avisar, correrAccionDirecta, enEscritorio],
  );

  const oirComandoVoz = (cmd: ComandoVoz) => {
    if (oyendoId === cmd.id) {
      detenerAudioRef.current?.();
      detenerAudioRef.current = null;
      setOyendoId(null);
      silenciarVozPor(800);
      return;
    }
    detenerAudioRef.current?.();
    setOyendoId(cmd.id);
    silenciarVozPor(15_000);
    detenerAudioRef.current = reproducirComandoVoz(cmd, () => {
      detenerAudioRef.current = null;
      setOyendoId(null);
      silenciarVozPor(800);
    });
  };

  const borrarComandoVoz = (cmd: ComandoVoz) => {
    if (oyendoId === cmd.id) {
      detenerAudioRef.current?.();
      detenerAudioRef.current = null;
      setOyendoId(null);
    }
    eliminarComandoVoz(cmd.id);
    setComandosVoz(listarComandosVoz());
    setAccionesLocales(listarAccionesEscritorio());
    setConfirmandoBorrado(null);
    avisar(`Comando de voz «${cmd.nombre}» eliminado.`);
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

  // Modo escucha por cámara: aplica la seguridad configurada en cada atajo y los filtros de iluminación.
  const captura = useSignCapture({
    modo: "pausa",
    activo: modoEscucha,
    filtros: filtrosCamara,
    pausaMs: 450,
    pausaQuietudMs: 900,
    maxDuracionMs: 3600,
    maxCuadrosSalida: 48,
    minCuadrosParaDescarte: 5,
  });
  const { onSegmento } = captura;
  const ajustes = useRef({
    modoEscucha,
    ejecutar: ejecucion.ejecutar,
    ejecutarLocal,
    accionesLocales,
    avisar,
  });
  ajustes.current = {
    modoEscucha,
    ejecutar: ejecucion.ejecutar,
    ejecutarLocal,
    accionesLocales,
    avisar,
  };
  const [ultimaEscucha, setUltimaEscucha] = useState("");
  useEffect(
    () =>
      onSegmento((secuencia) => {
        if (!ajustes.current.modoEscucha) return;
        const duracionMs =
          secuencia.cuadros.length >= 2
            ? secuencia.cuadros[secuencia.cuadros.length - 1]!.t_ms - secuencia.cuadros[0]!.t_ms
            : 0;
        reconocerGesto(secuencia, usuarioActual())
          .then((r) => {
            if (r.estado !== "coincidencia" || !r.gesto) {
              setUltimaEscucha("No reconocí ningún atajo.");
              return;
            }
            const local = ajustes.current.accionesLocales[r.gesto.id];
            const seg = local?.seguridad;
            const minima = Math.max(r.umbral, (seg?.confianza ?? Math.round(CONFIANZA_MINIMA * 100)) / 100);
            if (r.gesto.confianza < minima) {
              setUltimaEscucha("Confianza insuficiente para disparar este atajo.");
              return;
            }
            const requiereSostener = seg?.sostener ?? true;
            if (requiereSostener && duracionMs > 0 && duracionMs < 850) {
              setUltimaEscucha(`Sostén «${r.gesto.nombre}» al menos 1 s (editable en Editar).`);
              return;
            }
            if (local) {
              setUltimaEscucha(`Reconocí «${r.gesto.nombre}» (${formatearDecimal(r.gesto.confianza)}).`);
              void ajustes.current
                .ejecutarLocal(r.gesto.id, r.gesto.nombre, local)
                .catch((e: unknown) =>
                  ajustes.current.avisar(e instanceof Error ? e.message : "Error al ejecutar acción."),
                );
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

  const editarAtajo = (id: string, nombre: string) => {
    const local = accionesLocales[id];
    const tipoRuta = local && local.tipo !== "flujo" ? local.tipo : enEscritorio ? "aplicacion" : "navegador";
    navegar(`/atajos/nuevo/${tipoRuta}`, { state: { gesto: nombre, gestoId: id } });
  };

  const textoAccion = (g: Gesto): string => {
    const local = accionesLocales[g.id];
    if (local) return describirAccionEscritorio(local);
    return descripcionAccion(g.accion?.accion);
  };

  const iconoDeId = (id: string): string | null => {
    const local = accionesLocales[id];
    if (local?.tipo !== "aplicacion") return null;
    if (local.icono) return local.icono;
    return encontrarAppInstalada(appsWindows, local.aplicacion, local.nombreApp)?.icono ?? null;
  };

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="Un gesto o voz · una tarea o flujo"
        titulo="Atajos"
        acciones={
          <div className={estilos.cabeceraBotones}>
            <Boton variante="fantasma" compacto onClick={() => navegar("/atajos/historial")}>
              Historial
            </Boton>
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
          {accionPendiente ? (
            <div className={estilos.confirmar} role="alertdialog" aria-live="assertive" aria-label="Confirmar atajo">
              <span>
                ¿Ejecutar «{accionPendiente.nombre}»? Inicia en {accionPendiente.segundos} s.
              </span>
              <div className={estilos.confirmarAcciones}>
                <Boton
                  variante="acento"
                  compacto
                  onClick={() => {
                    const actual = accionPendiente;
                    setAccionPendiente(null);
                    void correrAccionDirecta(actual.accion).catch((e: unknown) =>
                      avisar(e instanceof Error ? e.message : "Error al ejecutar atajo."),
                    );
                  }}
                >
                  Ejecutar ahora
                </Boton>
                <Boton variante="contorno" compacto onClick={() => setAccionPendiente(null)}>
                  Cancelar
                </Boton>
              </div>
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
          {estado === "listo" && gestos.length === 0 && comandosVoz.length === 0 ? (
            <EstadoVacio
              icono="rayo"
              titulo="Aún no tienes atajos"
              texto="Graba un gesto o un comando de voz en Registrar seña para asignarle una tarea o flujo."
            >
              <Boton variante="acento" onClick={() => navegar("/registrar")}>
                Registrar gesto o voz
              </Boton>
            </EstadoVacio>
          ) : null}

          {comandosVoz.map((cmd) => {
            const local = accionesLocales[cmd.id];
            const iconoApp = iconoDeId(cmd.id);
            const pidiendoBorrado = confirmandoBorrado === cmd.id;
            const oyendo = oyendoId === cmd.id;
            const desc = local ? describirAccionEscritorio(local) : "Sin acción";
            return (
              <div key={cmd.id} className={estilos.fila}>
                <button
                  type="button"
                  className={estilos.filaBoton}
                  aria-label={`Comando de voz ${cmd.nombre}: ${desc}. Editar`}
                  onClick={() => editarAtajo(cmd.id, cmd.nombre)}
                >
                  <span className={estilos.icono}>
                    {iconoApp ? (
                      <img src={iconoApp} alt="" className={estilos.iconoApp} />
                    ) : (
                      <Icon nombre={local?.tipo === "flujo" ? "flujos" : "volumen"} tamano={22} />
                    )}
                  </span>
                  <span className={estilos.textos}>
                    <span className={estilos.textoNombre}>
                      {cmd.nombre} <span className={estilos.etiquetaVozChip}>Voz · «{cmd.frase}»</span>
                    </span>
                    <span className={estilos.descripcion}>{desc}</span>
                  </span>
                </button>

                <div className={estilos.filaAccionesPeq}>
                  <button
                    type="button"
                    className={[estilos.accionPeq, oyendo ? estilos.accionPeqActiva : ""].join(" ")}
                    onClick={() => oirComandoVoz(cmd)}
                  >
                    <Icon nombre="volumen" tamano={13} />
                    {oyendo ? "Parar" : "Oír"}
                  </button>

                  <button
                    type="button"
                    className={estilos.accionPeq}
                    onClick={() => editarAtajo(cmd.id, cmd.nombre)}
                  >
                    Editar
                  </button>

                  {pidiendoBorrado ? (
                    <div className={estilos.confirmarBorrado}>
                      <button type="button" className={estilos.borrarConfirmar} onClick={() => borrarComandoVoz(cmd)}>
                        Sí
                      </button>
                      <button type="button" className={estilos.borrarCancelar} onClick={() => setConfirmandoBorrado(null)}>
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className={estilos.borrarBotonPeq}
                      aria-label={`Eliminar comando de voz ${cmd.nombre}`}
                      title="Eliminar"
                      onClick={() => setConfirmandoBorrado(cmd.id)}
                    >
                      <Icon nombre="cerrar" tamano={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {estado === "listo"
            ? gestos.map((g) => {
                const tieneAccion = Boolean(g.accion || accionesLocales[g.id]);
                const mostrandoPose = gestoPose?.id === g.id;
                const pidiendoBorrado = confirmandoBorrado === g.id;
                const iconoApp = iconoDeId(g.id);
                return (
                  <div key={g.id} className={estilos.fila}>
                    <button
                      type="button"
                      className={estilos.filaBoton}
                      aria-label={`${g.nombre}: ${textoAccion(g)}. Editar`}
                      onClick={() => editarAtajo(g.id, g.nombre)}
                    >
                      <span className={estilos.icono}>
                        {iconoApp ? (
                          <img src={iconoApp} alt="" className={estilos.iconoApp} />
                        ) : (
                          <Icon
                            nombre={
                              accionesLocales[g.id]?.tipo === "flujo" || g.accion?.accion.tipo === "pipeline"
                                ? "flujos"
                                : accionesLocales[g.id]?.tipo === "api"
                                  ? "globo"
                                  : "mano"
                            }
                            tamano={22}
                          />
                        )}
                      </span>
                      <span className={estilos.textos}>
                        <span className={estilos.textoNombre}>{g.nombre}</span>
                        <span className={estilos.descripcion}>{textoAccion(g)}</span>
                      </span>
                    </button>

                    <div className={estilos.filaAccionesPeq}>
                      <button
                        type="button"
                        className={[estilos.accionPeq, mostrandoPose ? estilos.accionPeqActiva : ""].join(" ")}
                        onClick={() => setGestoPose((actual) => (actual?.id === g.id ? null : g))}
                      >
                        {mostrandoPose ? "Ocultar" : "Ver pose"}
                      </button>

                      {!tieneAccion && g.nombre.trim().toUpperCase() === NOMBRE_GESTO_AYUDA ? (
                        <button
                          type="button"
                          className={estilos.accionPeq}
                          onClick={() => void asignarDemoAyuda(g)}
                        >
                          Demo AYUDA
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={estilos.accionPeq}
                          onClick={() => editarAtajo(g.id, g.nombre)}
                        >
                          Editar
                        </button>
                      )}

                      {pidiendoBorrado ? (
                        <div className={estilos.confirmarBorrado}>
                          <button
                            type="button"
                            className={estilos.borrarConfirmar}
                            disabled={borrandoId === g.id}
                            onClick={() => void borrar(g)}
                          >
                            {borrandoId === g.id ? "…" : "Sí"}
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
                          className={estilos.borrarBotonPeq}
                          aria-label={`Eliminar gesto ${g.nombre}`}
                          title="Eliminar"
                          onClick={() => setConfirmandoBorrado(g.id)}
                        >
                          <Icon nombre="cerrar" tamano={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            : null}

          {estado === "listo" && (gestos.length > 0 || comandosVoz.length > 0) ? (
            <button
              type="button"
              className={estilos.anadir}
              onClick={() => navegar("/atajos/nuevo/aplicacion")}
            >
              <span className={estilos.anadirTexto}>+ Añadir atajo</span>
              <span className={estilos.anadirNota}>{enEscritorio ? "· tarea o flujo guardado" : "· texto, páginas o flujo"}</span>
            </button>
          ) : null}
        </div>

        <aside className={estilos.panel} aria-label="Modo escucha">
          <section className={estilos.seccion}>
            <p className="rotulo">Modo escucha</p>

            <div
              role="button"
              tabIndex={0}
              className={[estilos.tarjetaControl, modoEscucha ? estilos.tarjetaControlActiva : ""].join(" ")}
              onClick={alternarModoEscucha}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  alternarModoEscucha();
                }
              }}
            >
              <span className={estilos.tarjetaControlIzq}>
                <span className={estilos.tarjetaControlIcono}>
                  <Icon nombre="mano" tamano={18} />
                </span>
                <span className={estilos.tarjetaControlTextos}>
                  <span className={estilos.tarjetaControlTitulo}>Cámara (gestos)</span>
                  <span className={estilos.tarjetaControlEstado}>
                    {modoEscucha ? "Activa · vigilando gestos" : "En pausa · pulsa para activar"}
                  </span>
                </span>
              </span>
              <span onClick={(e) => e.stopPropagation()}>
                <Interruptor activo={modoEscucha} onChange={alternarModoEscucha} etiqueta="Activar escucha por cámara" />
              </span>
            </div>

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
            ) : (
              <p className={estilos.textoPanel}>{TEXTO_MODO_ESCUCHA}</p>
            )}
            {modoEscucha && captura.error ? <p className={estilos.textoPanel} role="alert">{captura.error}</p> : null}
            {modoEscucha && ultimaEscucha ? <p className={estilos.textoPanel} aria-live="polite">{ultimaEscucha}</p> : null}

            <div className={estilos.escuchaVozBloque}>
              <div
                role="button"
                tabIndex={0}
                className={[estilos.tarjetaControl, escuchaVoz ? estilos.tarjetaControlActiva : ""].join(" ")}
                onClick={() => setEscuchaVoz(!escuchaVoz)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setEscuchaVoz(!escuchaVoz);
                  }
                }}
              >
                <span className={estilos.tarjetaControlIzq}>
                  <span className={estilos.tarjetaControlIcono}>
                    <Icon nombre="volumen" tamano={18} />
                  </span>
                  <span className={estilos.tarjetaControlTextos}>
                    <span className={estilos.tarjetaControlTitulo}>Micrófono (voz offline)</span>
                    <span className={estilos.tarjetaControlEstado}>
                      {escuchaVoz ? "Activo · Vosk en español" : "En pausa · pulsa para activar"}
                    </span>
                  </span>
                </span>
                <span onClick={(e) => e.stopPropagation()}>
                  <Interruptor activo={escuchaVoz} onChange={setEscuchaVoz} etiqueta="Activar escucha por voz" />
                </span>
              </div>

              {escuchaVoz ? (
                <div className={estilos.medidorCaja}>
                  <div className={estilos.medidorCabecera}>
                    <span>Nivel de micrófono</span>
                    <span>{nivelMicro > 0.04 ? "Detectando voz" : "En silencio"}</span>
                  </div>
                  <div className={estilos.medidorPista} aria-hidden="true">
                    <div className={estilos.medidorRelleno} style={{ width: `${Math.round(nivelMicro * 100)}%` }} />
                  </div>
                  <div className={estilos.filtroRuidoFila}>
                    <span className={estilos.filtroRuidoEtiqueta}>Quitar ruido externo</span>
                    <Interruptor
                      activo={filtrarRuido}
                      onChange={alternarFiltrarRuido}
                      etiqueta="Quitar ruido externo"
                    />
                  </div>
                  {filtrarRuido ? (
                    <div className={estilos.filtroRuidoNiveles} role="radiogroup" aria-label="Nivel de filtro de ruido">
                      {(["suave", "medio", "fuerte"] as const).map((nivel) => (
                        <button
                          key={nivel}
                          type="button"
                          role="radio"
                          aria-checked={nivelFiltroRuido === nivel}
                          className={[
                            estilos.filtroNivelBtn,
                            nivelFiltroRuido === nivel ? estilos.filtroNivelBtnActivo : "",
                          ].join(" ")}
                          onClick={() => setNivelFiltroRuido(nivel)}
                        >
                          {nivel === "suave" ? "Suave" : nivel === "medio" ? "Medio" : "Fuerte"}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {parcialVoz ? (
                    <p className={estilos.textoTranscripcion} aria-live="polite">
                      Oyendo: «{parcialVoz}»
                    </p>
                  ) : null}
                  {ultimaVoz ? (
                    <p className={estilos.textoPanel} aria-live="polite">
                      {ultimaVoz}
                    </p>
                  ) : null}
                </div>
              ) : ultimaVoz ? (
                <p className={estilos.textoPanel} aria-live="polite">
                  {ultimaVoz}
                </p>
              ) : null}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
