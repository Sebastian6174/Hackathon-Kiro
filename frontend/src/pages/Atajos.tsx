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
import {
  coincideComandoVoz,
  crearReconocimientoVoz,
  eliminarComandoVoz,
  listarComandosVoz,
  reproducirComandoVoz,
  type ComandoVoz,
  type ReconocimientoVozWeb,
} from "../lib/comandosVoz";
import { crearAdaptadorReal, ejecutarFlujo } from "../lib/ejecutorFlujo";
import {
  borrarAccionEscritorio,
  describirAccionEscritorio,
  detenerEscuchaVozWindows,
  ejecutarAccionEscritorio,
  encontrarAppInstalada,
  esAppEscritorio,
  iniciarEscuchaVozWindows,
  leerEventosVozWindows,
  listarAccionesEscritorio,
  listarAplicacionesWindows,
  type AccionEscritorio,
  type AppInstalada,
} from "../lib/escritorio";
import { NOMBRE_GESTO_AYUDA, descripcionAccion, mensajePlayground, pipelineAyuda } from "../lib/playground";
import { formatearDecimal } from "../lib/texto";
import { hablar } from "../speech/speak";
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
  const [comandosVoz, setComandosVoz] = useState<ComandoVoz[]>(() => listarComandosVoz());
  const [accionesLocales, setAccionesLocales] = useState<Record<string, AccionEscritorio>>(() => listarAccionesEscritorio());
  const [appsWindows, setAppsWindows] = useState<AppInstalada[]>([]);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  const [mensajeError, setMensajeError] = useState("");
  const [recarga, setRecarga] = useState(0);
  const [registros, setRegistros] = useState<RegistroHistorial[]>([]);
  const [errorHistorial, setErrorHistorial] = useState("");
  const [recargaHistorial, setRecargaHistorial] = useState(0);

  // Eliminación, vista previa en maniquí y reproducción de comandos de voz.
  const [confirmandoBorrado, setConfirmandoBorrado] = useState<string | null>(null);
  const [borrandoId, setBorrandoId] = useState<string | null>(null);
  const [gestoPose, setGestoPose] = useState<Gesto | null>(null);
  const [secuenciaPose, setSecuenciaPose] = useState<Secuencia | null>(null);
  const [cargandoPose, setCargandoPose] = useState(false);
  const [errorPose, setErrorPose] = useState<string | null>(null);
  const [oyendoId, setOyendoId] = useState<string | null>(null);
  const detenerAudioRef = useRef<(() => void) | null>(null);
  const [escuchaVoz, setEscuchaVoz] = useState<boolean>(() => modoEscucha && listarComandosVoz().length > 0);
  const [ultimaVoz, setUltimaVoz] = useState("");
  const recVozRef = useRef<ReconocimientoVozWeb | null>(null);
  const ultimoDisparoVozRef = useRef<{ id: string; t: number }>({ id: "", t: 0 });
  const silenciarVozHastaRef = useRef<number>(0);

  useEffect(
    () => () => {
      detenerAudioRef.current?.();
      try {
        recVozRef.current?.stop();
      } catch {
        /* ignorar */
      }
      if (enEscritorio) void detenerEscuchaVozWindows();
    },
    [enEscritorio],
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

  const ejecutarLocal = useCallback(
    async (id: string, local: AccionEscritorio): Promise<void> => {
      if (local.tipo === "flujo") {
        const res = await ejecutarFlujo(local.flujo, crearAdaptadorReal(avisar));
        avisar(`Flujo «${local.nombre}» ejecutado (${res.pasosEjecutados} nodos).`);
        return;
      }
      if (local.tipo === "texto") {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(local.texto).catch(() => undefined);
        }
        avisar(`Texto: «${local.texto}»`);
        void hablar(local.texto);
        return;
      }
      if (local.tipo === "navegador" && !enEscritorio) {
        for (const u of local.urls) window.open(u, "_blank", "noopener,noreferrer");
        avisar(`Abriendo ${local.urls.length} página(s)…`);
        return;
      }
      const msg = await ejecutarAccionEscritorio(local);
      avisar(msg);
      void id;
    },
    [avisar, enEscritorio],
  );

  const probar = async (gesto: Gesto) => {
    const local = accionesLocales[gesto.id];
    if (local) {
      try {
        await ejecutarLocal(gesto.id, local);
      } catch (e) {
        avisar(e instanceof Error ? e.message : "No se pudo ejecutar la acción.");
      }
      return;
    }
    if (!gesto.accion) return;
    void ejecucion.ejecutar({ id: gesto.id, nombre: gesto.nombre, accionId: gesto.accion.id });
  };

  const probarComandoVoz = async (cmd: ComandoVoz) => {
    const local = accionesLocales[cmd.id];
    if (!local) {
      avisar(`«${cmd.nombre}» aún no tiene acción. Haz clic en él para configurarlo.`);
      return;
    }
    try {
      await ejecutarLocal(cmd.id, local);
    } catch (e) {
      avisar(e instanceof Error ? e.message : "No se pudo ejecutar el comando de voz.");
    }
  };

  const oirComandoVoz = (cmd: ComandoVoz) => {
    if (oyendoId === cmd.id) {
      detenerAudioRef.current?.();
      detenerAudioRef.current = null;
      setOyendoId(null);
      silenciarVozHastaRef.current = Date.now() + 800;
      return;
    }
    detenerAudioRef.current?.();
    setOyendoId(cmd.id);
    // Evita que el micrófono capte el propio audio reproducido por "Oír comando".
    silenciarVozHastaRef.current = Date.now() + 15_000;
    detenerAudioRef.current = reproducirComandoVoz(cmd, () => {
      detenerAudioRef.current = null;
      setOyendoId(null);
      silenciarVozHastaRef.current = Date.now() + 800;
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
  // Escucha activa de comandos de voz por micrófono (motor nativo offline de Windows en Tauri, o Web Speech API en navegador).
  const vozRef = useRef({ comandosVoz, accionesLocales, ejecutarLocal, avisar });
  vozRef.current = { comandosVoz, accionesLocales, ejecutarLocal, avisar };
  const claveFrasesVoz = comandosVoz.map((c) => `${c.id}:${c.frase}:${c.nombre}`).join("|");

  useEffect(() => {
    if (!escuchaVoz) {
      try {
        recVozRef.current?.stop();
      } catch {
        /* ignorar */
      }
      recVozRef.current = null;
      if (enEscritorio) void detenerEscuchaVozWindows();
      return;
    }

    const procesarTextoReconocido = (texto: string, confianza?: number) => {
      if (Date.now() < silenciarVozHastaRef.current) return;
      const match = coincideComandoVoz(texto, vozRef.current.comandosVoz);
      if (!match) {
        setUltimaVoz(`Escuché «${texto}» (sin comando coincidente).`);
        return;
      }
      const accion = vozRef.current.accionesLocales[match.id];
      if (!accion) {
        setUltimaVoz(`Escuché «${match.nombre}», pero aún no tiene actividad asignada.`);
        return;
      }
      const ahora = Date.now();
      if (ultimoDisparoVozRef.current.id === match.id && ahora - ultimoDisparoVozRef.current.t < 2200) {
        return;
      }
      ultimoDisparoVozRef.current = { id: match.id, t: ahora };
      const pct = typeof confianza === "number" && confianza > 0 ? ` (${Math.round(confianza * 100)}%)` : "";
      setUltimaVoz(`Escuché «${match.nombre}»${pct} → ejecutando…`);
      void vozRef.current
        .ejecutarLocal(match.id, accion)
        .catch((e: unknown) => vozRef.current.avisar(e instanceof Error ? e.message : "Error ejecutando comando."));
    };

    if (enEscritorio) {
      const frases = Array.from(
        new Set(
          vozRef.current.comandosVoz
            .flatMap((c) => [c.frase.trim(), c.nombre.trim()])
            .filter((s) => s.length > 0),
        ),
      );
      if (frases.length === 0) {
        setUltimaVoz("Graba al menos un comando de voz para escucharlo.");
        setEscuchaVoz(false);
        return;
      }

      let activo = true;
      let temporizador: number | null = null;
      let consultando = false;
      setUltimaVoz("Iniciando reconocimiento de voz nativo de Windows…");

      void iniciarEscuchaVozWindows(frases)
        .then(() => {
          if (!activo) return;
          temporizador = window.setInterval(() => {
            if (!activo || consultando) return;
            consultando = true;
            void leerEventosVozWindows()
              .then((res) => {
                if (!activo) return;
                if (res.ultimoEstado && res.eventos.length === 0) {
                  setUltimaVoz((prev) => (prev.startsWith("Escuché") ? prev : res.ultimoEstado));
                }
                for (const ev of res.eventos) {
                  const umbral = ev.esComando ? 0.42 : 0.5;
                  if (ev.confianza >= umbral) {
                    procesarTextoReconocido(ev.texto, ev.confianza);
                  }
                }
                if (!res.activo && res.ultimoEstado) {
                  setUltimaVoz(res.ultimoEstado);
                  setEscuchaVoz(false);
                }
              })
              .catch(() => undefined)
              .finally(() => {
                consultando = false;
              });
          }, 220);
        })
        .catch((e: unknown) => {
          if (!activo) return;
          setUltimaVoz(e instanceof Error ? e.message : "No se pudo iniciar el motor de voz de Windows.");
          setEscuchaVoz(false);
        });

      return () => {
        activo = false;
        if (temporizador !== null) window.clearInterval(temporizador);
        void detenerEscuchaVozWindows();
      };
    }

    const rec = crearReconocimientoVoz();
    if (!rec) {
      setUltimaVoz("Este navegador no soporta reconocimiento de voz continuo.");
      setEscuchaVoz(false);
      return;
    }
    let activo = true;
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const ultimo = ev.results[ev.results.length - 1];
      const texto = ultimo?.[0]?.transcript?.trim() ?? "";
      if (texto) procesarTextoReconocido(texto);
    };
    rec.onerror = (ev) => {
      if (ev.error === "no-speech" || ev.error === "aborted") return;
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        setUltimaVoz("Sin permiso de micrófono para escuchar comandos de voz.");
      } else if (ev.error === "network") {
        setUltimaVoz("El reconocimiento de voz del navegador requiere conexión a internet.");
      } else {
        setUltimaVoz(`Error al escuchar voz (${ev.error}).`);
      }
      activo = false;
      setEscuchaVoz(false);
    };
    rec.onend = () => {
      if (activo) {
        try {
          rec.start();
        } catch {
          setEscuchaVoz(false);
        }
      }
    };
    try {
      rec.start();
      recVozRef.current = rec;
      setUltimaVoz("Escuchando micrófono… di uno de tus comandos de voz.");
    } catch {
      setUltimaVoz("No se pudo iniciar la escucha de voz.");
      setEscuchaVoz(false);
    }
    return () => {
      activo = false;
      try {
        rec.stop();
      } catch {
        /* ignorar */
      }
      recVozRef.current = null;
    };
  }, [escuchaVoz, enEscritorio, claveFrasesVoz]);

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

  const abrirComandoVoz = (cmd: ComandoVoz) => {
    const local = accionesLocales[cmd.id];
    if (local?.tipo === "flujo") {
      navegar("/flujos", { state: { gestoId: cmd.id } });
      return;
    }
    const tipoRuta = local?.tipo ?? (enEscritorio ? "aplicacion" : "navegador");
    navegar(`/atajos/nuevo/${tipoRuta}`, { state: { gesto: cmd.nombre, gestoId: cmd.id } });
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
          {estado === "listo" && gestos.length === 0 && comandosVoz.length === 0 ? (
            <EstadoVacio icono="rayo" titulo="Aún no tienes atajos" texto="Graba un gesto o un comando de voz en Registrar seña. Si llamas AYUDA a un gesto, aquí podrás cargar la demo AYUDA con un botón.">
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
                  aria-label={`Comando de voz ${cmd.nombre}: ${desc}. Abrir`}
                  onClick={() => abrirComandoVoz(cmd)}
                >
                  <span className={estilos.icono}>
                    {iconoApp ? (
                      <img src={iconoApp} alt="" className={estilos.iconoApp} />
                    ) : (
                      <Icon nombre={local?.tipo === "flujo" ? "flujos" : "volumen"} tamano={24} />
                    )}
                  </span>
                  <span className={estilos.textos}>
                    <span className={estilos.textoNombre}>
                      {cmd.nombre} <span className={estilos.etiquetaVozChip}>Voz · «{cmd.frase}»</span>
                    </span>
                    <span className={estilos.descripcion}>{desc}</span>
                  </span>
                </button>

                <div className={estilos.filaAcciones}>
                  <Boton variante={oyendo ? "acento" : "contorno"} compacto icono="volumen" onClick={() => oirComandoVoz(cmd)}>
                    {oyendo ? "Detener" : "Oír comando"}
                  </Boton>

                  {local ? (
                    <Boton variante="contorno" compacto onClick={() => void probarComandoVoz(cmd)}>
                      Probar
                    </Boton>
                  ) : null}

                  {pidiendoBorrado ? (
                    <div className={estilos.confirmarBorrado}>
                      <button type="button" className={estilos.borrarConfirmar} onClick={() => borrarComandoVoz(cmd)}>
                        Sí, eliminar
                      </button>
                      <button type="button" className={estilos.borrarCancelar} onClick={() => setConfirmandoBorrado(null)}>
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className={estilos.borrarBoton}
                      aria-label={`Eliminar comando de voz ${cmd.nombre}`}
                      title="Eliminar comando de voz"
                      onClick={() => setConfirmandoBorrado(cmd.id)}
                    >
                      <Icon nombre="cerrar" tamano={15} />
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
          {estado === "listo" && (gestos.length > 0 || comandosVoz.length > 0) ? (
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
              onClick={() => {
                const proximo = !modoEscucha;
                alternarModoEscucha();
                if (comandosVoz.length > 0) setEscuchaVoz(proximo);
              }}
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

            <div className={estilos.escuchaVozBloque}>
              <button
                type="button"
                className={[estilos.estadoEscucha, estilos.estadoEscuchaPeq, escuchaVoz ? "" : estilos.estadoEscuchaPausa].join(" ")}
                onClick={() => setEscuchaVoz((v) => !v)}
                aria-pressed={escuchaVoz}
              >
                <span className={[estilos.puntoEstado, escuchaVoz ? estilos.puntoEstadoActivo : ""].join(" ")} />
                {escuchaVoz ? "Escuchando voz" : "Escuchar voz"}
              </button>
              {ultimaVoz ? <p className={estilos.textoPanel} aria-live="polite">{ultimaVoz}</p> : null}
            </div>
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
