// Tarea 9 · spec frontend-app · pantallas "6a/6b · Nuevo atajo": configurar la acción de un gesto con vista previa.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { asociarAccion, ejecutarPeticionApi, listarGestos, obtenerReferenciaGesto } from "../api/client";
import type { Gesto, Secuencia } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { ManiquiPose } from "../components/camara/ManiquiPose";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { CampoLinea } from "../components/ui/CampoLinea";
import { Interruptor } from "../components/ui/Interruptor";
import { Selector } from "../components/ui/Selector";
import {
  APLICACIONES_DETECTADAS,
  CONFIANZA_MINIMA,
  NAVEGADORES_DETECTADOS,
  OPCIONES_SI_ABIERTA,
  TIPOS_ACCION,
} from "../data/mock";
import { resumenAplicacion, resumenNavegador, resumenSimple } from "../lib/atajo";
import { crearAdaptadorReal, ejecutarFlujo, normalizarUrl } from "../lib/ejecutorFlujo";
import {
  esComandoVozId,
  listarComandosVoz,
  reproducirComandoVoz,
  type ComandoVoz,
} from "../lib/comandosVoz";
import {
  borrarAccionEscritorio,
  ejecutarAccionEscritorio,
  encontrarAppInstalada,
  esAppEscritorio,
  guardarAccionEscritorio,
  listarAplicacionesWindows,
  mostrarTextoFlotanteEscritorio,
  obtenerAccionEscritorio,
  parsearCabecerasApi,
  type AccionEscritorio,
  type AppInstalada,
  type SeguridadAtajo,
} from "../lib/escritorio";
import { listarFlujosGuardados, type FlujoGuardado } from "../lib/flujosGuardados";
import { accionDeInterfaz, mensajePlayground, NOTA_ESCRITORIO, tipoPermitido } from "../lib/playground";
import { formatearDecimal, normalizar } from "../lib/texto";
import { hablar } from "../speech/speak";
import { useAppState } from "../state/AppState";
import type { MetodoApi, TipoAccion } from "../types";
import estilos from "./NuevoAtajo.module.css";

const PERFILES = ["Univalle", "Personal", "Trabajo"] as const;

const CONFIG_SIMPLE: Record<"teclado" | "texto" | "comando", { titulo: string; etiqueta: string; placeholder: string; valor: string; aviso?: string }> = {
  teclado: { titulo: "Atajo de teclado", etiqueta: "Combinación de teclas", placeholder: "Ctrl + Alt + T", valor: "→" },
  texto: { titulo: "Escribir texto", etiqueta: "Texto que se escribirá", placeholder: "Hola, ¿en qué te ayudo?", valor: "Hola, ¿en qué te ayudo?" },
  comando: {
    titulo: "Comando",
    etiqueta: "Comando de terminal",
    placeholder: "echo hola",
    valor: "echo hola",
    aviso: "Por seguridad, los comandos siempre piden confirmación antes de ejecutarse.",
  },
};

function esTipoAccion(valor: string | undefined): valor is TipoAccion {
  return TIPOS_ACCION.some((t) => t.id === valor);
}

export function NuevoAtajo() {
  const navegar = useNavigate();
  const ubicacion = useLocation();
  const { tipo: tipoUrl } = useParams();
  const { avisar } = useAppState();
  const enEscritorio = esAppEscritorio();

  const tipo: TipoAccion = esTipoAccion(tipoUrl) ? tipoUrl : "navegador";
  const estadoUbicacion = ubicacion.state as { gesto?: string; gestoId?: string } | null;
  const [gestoId, setGestoId] = useState(estadoUbicacion?.gestoId ?? "");
  const [gestos, setGestos] = useState<Gesto[]>([]);
  const [comandosVoz] = useState<ComandoVoz[]>(() => listarComandosVoz());
  const [flujosGuardados] = useState<FlujoGuardado[]>(() => listarFlujosGuardados());
  const [modoAccion, setModoAccion] = useState<"tarea" | "flujo">(() => {
    const previa = estadoUbicacion?.gestoId ? obtenerAccionEscritorio(estadoUbicacion.gestoId) : null;
    return previa?.tipo === "flujo" ? "flujo" : "tarea";
  });
  const [flujoElegidoId, setFlujoElegidoId] = useState<string>(() => {
    const lista = listarFlujosGuardados();
    const previa = estadoUbicacion?.gestoId ? obtenerAccionEscritorio(estadoUbicacion.gestoId) : null;
    if (previa?.tipo === "flujo") {
      const porId = previa.flujoId ? lista.find((f) => f.id === previa.flujoId) : undefined;
      if (porId) return porId.id;
      const porNombre = lista.find((f) => f.nombre === previa.nombre);
      if (porNombre) return porNombre.id;
    }
    return lista[0]?.id ?? "";
  });
  const [cargandoGestos, setCargandoGestos] = useState(true);
  const [errorGestos, setErrorGestos] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [probando, setProbando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState("");
  const [verManiqui, setVerManiqui] = useState(false);
  const [oyendoComando, setOyendoComando] = useState(false);
  const [referencia, setReferencia] = useState<Secuencia | null>(null);
  const [cargandoRef, setCargandoRef] = useState(false);
  const [errorRef, setErrorRef] = useState<string | null>(null);

  const comandoVozActual = comandosVoz.find((c) => c.id === gestoId) ?? null;
  const esVozSeleccionada = comandoVozActual !== null || esComandoVozId(gestoId);
  const accionActualGuardada = gestoId ? obtenerAccionEscritorio(gestoId) : null;
  const gesto =
    comandoVozActual?.nombre ??
    gestos.find((g) => g.id === gestoId)?.nombre ??
    estadoUbicacion?.gesto ??
    "";
  const totalDisparadores = gestos.length + comandosVoz.length;

  useEffect(() => {
    let vigente = true;
    setCargandoGestos(true);
    listarGestos(usuarioActual())
      .then((r) => {
        if (!vigente) return;
        setGestos(r);
        setErrorGestos("");
        const primero = r[0]?.id ?? comandosVoz[0]?.id ?? "";
        setGestoId((actual) => (actual || !primero ? actual : primero));
      })
      .catch((e: unknown) => {
        if (vigente) {
          setErrorGestos(mensajePlayground(e, "No pudimos cargar tus gestos."));
          if (comandosVoz[0]) setGestoId((actual) => actual || comandosVoz[0]!.id);
        }
      })
      .finally(() => {
        if (vigente) setCargandoGestos(false);
      });
    return () => {
      vigente = false;
    };
  }, [comandosVoz]);

  // Carga la secuencia de referencia para el maniquí cuando se muestra la vista de pose de un gesto.
  useEffect(() => {
    if (!verManiqui || !gestoId || esVozSeleccionada) {
      setReferencia(null);
      setErrorRef(null);
      return;
    }
    let vigente = true;
    setCargandoRef(true);
    setErrorRef(null);
    obtenerReferenciaGesto(gestoId, usuarioActual())
      .then((sec) => {
        if (vigente) setReferencia(sec);
      })
      .catch((e: unknown) => {
        if (vigente) {
          setReferencia(null);
          setErrorRef(mensajePlayground(e, "Este gesto no tiene pose guardada todavía."));
        }
      })
      .finally(() => {
        if (vigente) setCargandoRef(false);
      });
    return () => {
      vigente = false;
    };
  }, [verManiqui, gestoId, esVozSeleccionada]);

  const [appsWindows, setAppsWindows] = useState<AppInstalada[] | null>(null);
  const [cargandoApps, setCargandoApps] = useState(false);
  const [appId, setAppId] = useState("vscode");
  const [consultaApp, setConsultaApp] = useState<string>("");
  const [mostrarBusquedaApp, setMostrarBusquedaApp] = useState(false);
  const [argumentos, setArgumentos] = useState("");
  const [siAbierta, setSiAbierta] = useState<string>(OPCIONES_SI_ABIERTA[0]);
  const [navegadorId, setNavegadorId] = useState("chrome");
  const [perfil, setPerfil] = useState(0);
  const [urls, setUrls] = useState<string[]>([""]);
  const [ventanaNueva, setVentanaNueva] = useState(true);
  const [incognito, setIncognito] = useState(false);
  const [valorSimple, setValorSimple] = useState<Record<string, string>>({
    teclado: CONFIG_SIMPLE.teclado.valor,
    texto: CONFIG_SIMPLE.texto.valor,
    comando: CONFIG_SIMPLE.comando.valor,
  });
  const [metodoApi, setMetodoApi] = useState<MetodoApi>("GET");
  const [urlApi, setUrlApi] = useState("https://");
  const [cabecerasApi, setCabecerasApi] = useState("");
  const [cuerpoApi, setCuerpoApi] = useState("");
  const [extraerApi, setExtraerApi] = useState("");
  const [mostrarRespuestaApi, setMostrarRespuestaApi] = useState(true);
  const [pedirConfirmacion, setPedirConfirmacion] = useState(false);
  const [sostener, setSostener] = useState(true);
  const [confianza, setConfianza] = useState(Math.round(CONFIANZA_MINIMA * 100));

  const cargarAppsWindows = (forzar = false) => {
    if (!enEscritorio) return;
    setCargandoApps(true);
    listarAplicacionesWindows(forzar)
      .then((lista) => setAppsWindows(lista))
      .catch(() => setAppsWindows([]))
      .finally(() => setCargandoApps(false));
  };

  useEffect(() => {
    if (!enEscritorio) return;
    let vigente = true;
    setCargandoApps(true);
    listarAplicacionesWindows(false)
      .then((lista) => {
        if (vigente) setAppsWindows(lista);
      })
      .catch(() => {
        if (vigente) setAppsWindows([]);
      })
      .finally(() => {
        if (vigente) setCargandoApps(false);
      });
    return () => {
      vigente = false;
    };
  }, [enEscritorio]);

  // Precarga la acción guardada del gesto (escritorio o backend) y su configuración de seguridad.
  useEffect(() => {
    if (!gestoId) return;
    const previa = obtenerAccionEscritorio(gestoId);
    if (previa) {
      if (previa.seguridad) {
        setPedirConfirmacion(previa.seguridad.confirmar);
        setSostener(previa.seguridad.sostener);
        setConfianza(previa.seguridad.confianza);
      } else {
        setPedirConfirmacion(previa.tipo === "flujo");
        setSostener(true);
        setConfianza(Math.round(CONFIANZA_MINIMA * 100));
      }

      if (previa.tipo === "flujo") {
        setModoAccion("flujo");
        const match =
          (previa.flujoId ? flujosGuardados.find((f) => f.id === previa.flujoId) : undefined) ??
          flujosGuardados.find((f) => f.nombre === previa.nombre);
        if (match) setFlujoElegidoId(match.id);
        return;
      }

      setModoAccion("tarea");
      if (previa.tipo === "aplicacion") {
        const emparejada = appsWindows ? encontrarAppInstalada(appsWindows, previa.aplicacion, previa.nombreApp) : null;
        setAppId(emparejada ? emparejada.id : previa.aplicacion);
        setArgumentos(previa.argumentos);
      } else if (previa.tipo === "navegador") {
        setNavegadorId(previa.navegador);
        setUrls(previa.urls.length > 0 ? previa.urls : [""]);
        setVentanaNueva(previa.ventanaNueva);
        setIncognito(previa.incognito);
      } else if (previa.tipo === "teclado") {
        setValorSimple((p) => ({ ...p, teclado: previa.combinacion }));
      } else if (previa.tipo === "texto") {
        setValorSimple((p) => ({ ...p, texto: previa.texto }));
      } else if (previa.tipo === "comando") {
        setValorSimple((p) => ({ ...p, comando: previa.comando }));
      } else if (previa.tipo === "api") {
        setMetodoApi(previa.metodo);
        setUrlApi(previa.url);
        setCabecerasApi(previa.cabeceras);
        setCuerpoApi(previa.cuerpo);
        setExtraerApi(previa.extraer);
        setMostrarRespuestaApi(previa.mostrarRespuesta);
      }
      return;
    }

    const gestoActual = gestos.find((g) => g.id === gestoId);
    const accionSrv = gestoActual?.accion?.accion;
    if (accionSrv) {
      setModoAccion("tarea");
      if (accionSrv.tipo === "texto") {
        setValorSimple((p) => ({ ...p, texto: accionSrv.texto }));
      } else if (accionSrv.tipo === "url") {
        setUrls([accionSrv.url]);
      } else if (accionSrv.tipo === "pipeline") {
        const urlsPipeline = accionSrv.pasos.filter((p) => p.tipo === "url").map((p) => p.url);
        if (urlsPipeline.length > 0) setUrls(urlsPipeline);
      }
    }
  }, [gestoId, gestos, appsWindows, flujosGuardados]);

  // Si ya cargaron las apps reales de Windows y aún tenemos un id temporal/no encontrado, resolvemos por alias o elegimos la primera.
  useEffect(() => {
    if (!enEscritorio || !appsWindows || appsWindows.length === 0) return;
    setAppId((actual) => {
      const previa = gestoId ? obtenerAccionEscritorio(gestoId) : null;
      const nombrePrevio = previa?.tipo === "aplicacion" ? previa.nombreApp : undefined;
      const emparejada = encontrarAppInstalada(appsWindows, actual, nombrePrevio);
      return emparejada ? emparejada.id : appsWindows[0]!.id;
    });
  }, [enEscritorio, appsWindows, gestoId]);

  const catalogoApps = useMemo(() => {
    if (enEscritorio && appsWindows && appsWindows.length > 0) {
      return appsWindows.map((a) => ({
        id: a.id,
        nombre: a.nombre,
        nombreCompleto: a.nombre,
        inicial: (a.nombre.trim()[0] ?? "A").toUpperCase(),
        icono: a.icono,
      }));
    }
    return APLICACIONES_DETECTADAS.map((a) => ({
      id: a.id,
      nombre: a.nombre,
      nombreCompleto: a.nombreCompleto ?? a.nombre,
      inicial: a.inicial,
      icono: null as string | null,
    }));
  }, [enEscritorio, appsWindows]);

  const app = catalogoApps.find((a) => a.id === appId) ?? catalogoApps[0]!;
  const navegador = NAVEGADORES_DETECTADOS.find((n) => n.id === navegadorId) ?? NAVEGADORES_DETECTADOS[0]!;

  const appsVisibles = useMemo(() => {
    const q = consultaApp.trim();
    const filtradas = q
      ? catalogoApps.filter((a) => normalizar(a.nombre).includes(normalizar(q)))
      : catalogoApps;
    // Mantiene visible primero la aplicación seleccionada cuando no hay búsqueda activa.
    if (!q) {
      const idx = filtradas.findIndex((a) => a.id === appId);
      if (idx > 0) {
        return [filtradas[idx]!, ...filtradas.slice(0, idx), ...filtradas.slice(idx + 1)];
      }
    }
    return filtradas;
  }, [catalogoApps, consultaApp, appId]);

  const flujoElegido = flujosGuardados.find((f) => f.id === flujoElegidoId) ?? null;

  const resumen = useMemo(() => {
    if (modoAccion === "flujo") {
      if (!flujoElegido) {
        return {
          frase: `Elige un flujo guardado para «${gesto || "tu disparador"}».`,
          pasos: ["Crea o selecciona un flujo guardado"],
        };
      }
      const pasosNodos = flujoElegido.flujo.nodos
        .filter((n) => n.plantilla !== "gesto")
        .map((n) => `${n.tipo}: ${n.titulo}`);
      return {
        frase: `${esVozSeleccionada ? "Al decir" : "Al hacer"} «${gesto || "tu disparador"}», se ejecuta el flujo «${flujoElegido.nombre}».`,
        pasos: pasosNodos.length > 0 ? pasosNodos : ["Flujo sin pasos"],
      };
    }
    if (tipo === "aplicacion") {
      return resumenAplicacion({ gesto: gesto || "tu gesto", aplicacion: app.nombreCompleto ?? app.nombre, argumentos, siAbierta });
    }
    if (tipo === "navegador") {
      return resumenNavegador({ gesto: gesto || "tu gesto", navegador: navegador.nombre, perfil: PERFILES[perfil] ?? "", urls });
    }
    if (tipo === "api") {
      const urlLimpia = urlApi.trim() || "(sin URL)";
      const pasos = [`${metodoApi} ${urlLimpia}`];
      if (extraerApi.trim()) pasos.push(`Extraer campo JSON: ${extraerApi.trim()}`);
      if (mostrarRespuestaApi) pasos.push("Mostrar respuesta en pantalla");
      return {
        frase: `${esVozSeleccionada ? "Al decir" : "Al hacer"} «${gesto || "tu gesto"}», se ejecuta ${metodoApi} a la API.`,
        pasos,
      };
    }
    const config = CONFIG_SIMPLE[tipo];
    return resumenSimple({ gesto: gesto || "tu gesto", accion: config.titulo, valor: valorSimple[tipo] ?? "" });
  }, [
    modoAccion,
    flujoElegido,
    esVozSeleccionada,
    tipo,
    gesto,
    app,
    argumentos,
    siAbierta,
    navegador,
    perfil,
    urls,
    valorSimple,
    metodoApi,
    urlApi,
    extraerApi,
    mostrarRespuestaApi,
  ]);

  const cambiarTipo = (nuevo: TipoAccion) => {
    setModoAccion("tarea");
    if (nuevo === tipo) return;
    navegar(`/atajos/nuevo/${nuevo}`, { replace: true, state: { gesto, gestoId } });
  };

  const urlsNormalizadas = useMemo(
    () => urls.map((u) => normalizarUrl(u)).filter((u): u is string => u !== null),
    [urls],
  );

  const seguridadActual = useMemo<SeguridadAtajo>(
    () => ({ confirmar: pedirConfirmacion, sostener, confianza }),
    [pedirConfirmacion, sostener, confianza],
  );

  const accionServidor = accionDeInterfaz(tipo, { texto: valorSimple.texto ?? "", urls: urlsNormalizadas });

  const accionEscritorio = useMemo<AccionEscritorio | null>(() => {
    if (modoAccion === "flujo") {
      if (!flujoElegido) return null;
      const copiaFlujo = JSON.parse(JSON.stringify(flujoElegido.flujo)) as FlujoGuardado["flujo"];
      const dispNombre = gesto || "Disparador";
      copiaFlujo.nodos = copiaFlujo.nodos.map((n) =>
        n.plantilla === "gesto"
          ? {
              ...n,
              tipo: esVozSeleccionada ? "Disparador · voz" : "Disparador · gesto",
              titulo: dispNombre,
              config: { ...n.config, gestoId },
            }
          : n,
      );
      return {
        tipo: "flujo",
        nombre: flujoElegido.nombre,
        flujoId: flujoElegido.id,
        flujo: copiaFlujo,
        seguridad: seguridadActual,
      };
    }
    if (tipo === "aplicacion") {
      return {
        tipo: "aplicacion",
        aplicacion: app.id,
        nombreApp: app.nombreCompleto ?? app.nombre,
        argumentos: argumentos.trim(),
        icono: app.icono ?? null,
        seguridad: seguridadActual,
      };
    }
    if (tipo === "navegador") {
      if (urlsNormalizadas.length === 0) return null;
      return {
        tipo: "navegador",
        navegador: navegador.id,
        urls: urlsNormalizadas,
        ventanaNueva,
        incognito,
        seguridad: seguridadActual,
      };
    }
    if (tipo === "teclado") {
      const comb = (valorSimple.teclado ?? "").trim();
      return comb ? { tipo: "teclado", combinacion: comb, seguridad: seguridadActual } : null;
    }
    if (tipo === "texto") {
      const txt = (valorSimple.texto ?? "").trim();
      return txt ? { tipo: "texto", texto: txt, seguridad: seguridadActual } : null;
    }
    if (tipo === "comando") {
      const cmd = (valorSimple.comando ?? "").trim();
      return cmd ? { tipo: "comando", comando: cmd, seguridad: seguridadActual } : null;
    }
    if (tipo === "api") {
      const urlNorm = normalizarUrl(urlApi);
      if (!urlNorm) return null;
      return {
        tipo: "api",
        metodo: metodoApi,
        url: urlNorm,
        cabeceras: cabecerasApi,
        cuerpo: cuerpoApi,
        extraer: extraerApi.trim(),
        mostrarRespuesta: mostrarRespuestaApi,
        seguridad: seguridadActual,
      };
    }
    return null;
  }, [
    modoAccion,
    flujoElegido,
    gesto,
    esVozSeleccionada,
    gestoId,
    seguridadActual,
    tipo,
    app,
    argumentos,
    navegador,
    urlsNormalizadas,
    ventanaNueva,
    incognito,
    valorSimple,
    metodoApi,
    urlApi,
    cabecerasApi,
    cuerpoApi,
    extraerApi,
    mostrarRespuestaApi,
  ]);

  const permitido = modoAccion === "flujo" ? true : tipoPermitido(tipo, enEscritorio);
  const accionValida =
    modoAccion === "flujo"
      ? flujoElegido !== null
      : tipo === "api"
        ? accionEscritorio !== null
        : esVozSeleccionada
          ? accionEscritorio !== null
          : tipo === "texto" || tipo === "navegador"
            ? accionServidor !== null
            : enEscritorio && accionEscritorio !== null;
  const puedeGuardar = permitido && gestoId !== "" && accionValida && !guardando;

  const guardar = async () => {
    if (!puedeGuardar) return;
    setErrorGuardar("");
    setGuardando(true);
    try {
      if (modoAccion === "flujo" && accionEscritorio) {
        guardarAccionEscritorio(gestoId, accionEscritorio);
      } else if (tipo === "api" && accionEscritorio) {
        guardarAccionEscritorio(gestoId, accionEscritorio);
      } else if (esVozSeleccionada) {
        if (accionEscritorio) {
          guardarAccionEscritorio(gestoId, accionEscritorio);
        }
      } else if (tipo === "texto" && accionServidor) {
        await asociarAccion(gestoId, accionServidor, usuarioActual());
        if (accionEscritorio) guardarAccionEscritorio(gestoId, accionEscritorio);
      } else if (tipo === "navegador" && accionServidor) {
        await asociarAccion(gestoId, accionServidor, usuarioActual());
        if (accionEscritorio) guardarAccionEscritorio(gestoId, accionEscritorio);
      } else if (enEscritorio && accionEscritorio) {
        guardarAccionEscritorio(gestoId, accionEscritorio);
      }
      avisar(`Atajo «${gesto}» guardado`);
      navegar("/atajos");
    } catch (e) {
      setErrorGuardar(mensajePlayground(e, "No se pudo guardar el atajo."));
    } finally {
      setGuardando(false);
    }
  };

  const quitarAccionAsignada = () => {
    if (!gestoId) return;
    borrarAccionEscritorio(gestoId);
    avisar(`Se quitó la tarea asignada a «${gesto}» (tu audio/gesto sigue guardado).`);
    navegar("/atajos");
  };

  const probarAhora = async () => {
    setProbando(true);
    try {
      if (modoAccion === "flujo") {
        if (!flujoElegido) {
          avisar("Elige un flujo guardado para probar.");
          return;
        }
        const res = await ejecutarFlujo(flujoElegido.flujo, crearAdaptadorReal(avisar));
        avisar(`Flujo «${flujoElegido.nombre}» ejecutado (${res.pasosEjecutados} nodos).`);
        return;
      }
      if (tipo === "texto") {
        const texto = (valorSimple.texto ?? "").trim();
        if (!texto) {
          avisar("Escribe un texto para probar.");
          return;
        }
        if (enEscritorio) void mostrarTextoFlotanteEscritorio("Señas Vivas · Texto", texto, 4500);
        avisar(`Texto: «${texto}»`);
        void hablar(texto);
        return;
      }
      if (tipo === "api") {
        const urlNorm = normalizarUrl(urlApi);
        if (!urlNorm) {
          avisar("Escribe una URL válida (ej.: https://catfact.ninja/fact).");
          return;
        }
        const res = await ejecutarPeticionApi({
          url: urlNorm,
          metodo: metodoApi,
          cabeceras: parsearCabecerasApi(cabecerasApi),
          cuerpo: cuerpoApi,
          extraer: extraerApi.trim(),
        });
        const contenido = (res.extraido || res.texto || "").trim();
        if (!res.ok) {
          avisar(`API ${metodoApi} respondió ${res.estado || "error"}: ${contenido.slice(0, 140)}`);
          return;
        }
        const resumenResp = contenido ? contenido.slice(0, 220) : `API ${metodoApi} OK (${res.estado})`;
        if (enEscritorio && mostrarRespuestaApi) {
          void mostrarTextoFlotanteEscritorio(`API · ${metodoApi} (${res.estado})`, resumenResp, 5000);
        }
        avisar(resumenResp);
        return;
      }
      if (enEscritorio && accionEscritorio) {
        const respuesta = await ejecutarAccionEscritorio(accionEscritorio);
        avisar(respuesta);
        return;
      }
      if (tipo === "navegador") {
        if (urlsNormalizadas.length === 0) {
          avisar("Agrega al menos una URL válida (ej.: https://youtube.com)");
          return;
        }
        for (const u of urlsNormalizadas) window.open(u, "_blank", "noopener,noreferrer");
        avisar(`Abriendo ${urlsNormalizadas.length} página(s)…`);
        return;
      }
      avisar(`Simulación: ${resumen.pasos[0] ?? "sin pasos"}`);
    } catch (e) {
      avisar(e instanceof Error ? e.message : "No se pudo ejecutar la acción.");
    } finally {
      setProbando(false);
    }
  };

  const cambiarUrl = (i: number, valor: string) => setUrls((previas) => previas.map((u, j) => (j === i ? valor : u)));

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo={enEscritorio ? "Nuevo atajo · app de escritorio" : "Nuevo atajo · acción simple"}
        titulo="Configurar atajo"
        acciones={
          <>
            <Boton variante="fantasma" onClick={() => navegar("/atajos")}>
              Cancelar
            </Boton>
            <Boton variante="claro" disabled={!puedeGuardar} onClick={() => void guardar()}>
              {guardando ? "Guardando…" : "Guardar atajo"}
            </Boton>
          </>
        }
      />

      <div className={estilos.cuerpo}>
        <div className={estilos.configuracion}>
          <section className={estilos.gesto} aria-label="Disparador del atajo">
            <span className={estilos.gestoVista}>
              <Icon nombre={esVozSeleccionada ? "volumen" : "mano"} tamano={28} />
            </span>
            <span className={estilos.gestoTextos}>
              <span className="rotulo">{esVozSeleccionada ? "1 · Comando de voz" : "1 · Gesto o voz"}</span>
              <span className={estilos.gestoNombre}>{gesto || "Sin elegir"}</span>
              <span className={estilos.gestoDetalle}>
                {errorGestos && comandosVoz.length === 0
                  ? errorGestos
                  : cargandoGestos && comandosVoz.length === 0
                    ? "Cargando tus gestos y comandos de voz…"
                    : totalDisparadores === 0
                      ? "Aún no has grabado un gesto ni un comando de voz"
                      : comandoVozActual
                        ? `Frase: «${comandoVozActual.frase}» · elige otro abajo`
                        : `${gestos.length} gestos · ${comandosVoz.length} voz · elige uno abajo`}
              </span>
            </span>
            <div className={estilos.gestoAcciones}>
              {comandoVozActual ? (
                <Boton
                  variante="contorno"
                  compacto
                  icono="volumen"
                  disabled={oyendoComando}
                  onClick={() => {
                    setOyendoComando(true);
                    reproducirComandoVoz(comandoVozActual, () => setOyendoComando(false));
                  }}
                >
                  {oyendoComando ? "Oyendo…" : "Oír comando"}
                </Boton>
              ) : gestoId ? (
                <Boton variante="contorno" compacto onClick={() => setVerManiqui((v) => !v)}>
                  {verManiqui ? "Ocultar pose" : "Ver pose"}
                </Boton>
              ) : null}
              <Boton variante="contorno" compacto icono="regrabar" onClick={() => navegar("/registrar")}>
                {totalDisparadores === 0 ? "Grabar" : "Nuevo"}
              </Boton>
            </div>
          </section>

          {totalDisparadores > 0 ? (
            <div className={estilos.listaGestos} role="radiogroup" aria-label="Tus gestos y comandos de voz">
              {comandosVoz.map((c) => {
                const activo = c.id === gestoId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={activo}
                    className={[estilos.gestoChip, activo ? estilos.gestoChipActivo : ""].join(" ")}
                    onClick={() => {
                      setVerManiqui(false);
                      setGestoId(c.id);
                    }}
                  >
                    <Icon nombre="volumen" tamano={14} />
                    <span>{c.nombre}</span>
                  </button>
                );
              })}
              {gestos.map((g) => {
                const activo = g.id === gestoId;
                return (
                  <button
                    key={g.id}
                    type="button"
                    role="radio"
                    aria-checked={activo}
                    className={[estilos.gestoChip, activo ? estilos.gestoChipActivo : ""].join(" ")}
                    onClick={() => setGestoId(g.id)}
                  >
                    <Icon nombre="mano" tamano={14} />
                    <span>{g.nombre}</span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {verManiqui && gestoId && !esVozSeleccionada ? (
            <ManiquiPose
              compacto
              titulo={`Pose guardada · ${gesto}`}
              secuencia={referencia}
              cargando={cargandoRef}
              error={errorRef}
            />
          ) : null}

          <div className={estilos.divisor} />

          <section className={estilos.paso}>
            <p className="rotulo">{esVozSeleccionada ? "2 · ¿Qué hace el comando de voz?" : "2 · ¿Qué hace el gesto?"}</p>
            <div className={estilos.modoSelector} role="tablist" aria-label="Elegir entre tarea específica o flujo guardado">
              <button
                type="button"
                role="tab"
                aria-selected={modoAccion === "tarea"}
                className={[estilos.modoBtn, modoAccion === "tarea" ? estilos.modoBtnActivo : ""].join(" ")}
                onClick={() => setModoAccion("tarea")}
              >
                <Icon nombre="rayo" tamano={15} />
                Tarea específica
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modoAccion === "flujo"}
                className={[estilos.modoBtn, modoAccion === "flujo" ? estilos.modoBtnActivo : ""].join(" ")}
                onClick={() => setModoAccion("flujo")}
              >
                <Icon nombre="flujos" tamano={15} />
                Flujo guardado ({flujosGuardados.length})
              </button>
            </div>

            {modoAccion === "tarea" ? (
              <div className={estilos.tipos} role="radiogroup" aria-label="Tipo de acción">
                {TIPOS_ACCION.map((t) => {
                  const activo = t.id === tipo;
                  const habilitado = tipoPermitido(t.id, enEscritorio);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={activo}
                      disabled={!habilitado}
                      title={habilitado ? undefined : NOTA_ESCRITORIO}
                      className={[estilos.tipo, activo ? estilos.tipoActivo : "", !habilitado ? estilos.tipoDeshabilitado : ""].join(" ")}
                      onClick={() => cambiarTipo(t.id)}
                    >
                      <span className={estilos.tipoTexto}>{t.nombre}</span>
                      {habilitado ? null : <span className={estilos.tipoBadge}>{NOTA_ESCRITORIO}</span>}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </section>

          <section className={estilos.paso}>
            {!permitido ? <p className={estilos.aviso}>{NOTA_ESCRITORIO}. En el navegador web solo se permiten texto y páginas web.</p> : null}
            {errorGuardar ? (
              <p className={estilos.aviso} role="alert">
                {errorGuardar}
              </p>
            ) : null}

            {modoAccion === "flujo" ? (
              <div className={estilos.flujosSelector}>
                <div className={estilos.detalleTitulo}>
                  <p className="rotulo">3 · Elige un flujo (puedes asignarlo a varios atajos)</p>
                  <button type="button" className={estilos.buscarApp} onClick={() => navegar("/flujos")}>
                    <Icon nombre="flujos" tamano={14} />
                    + Crear flujo
                  </button>
                </div>
                {flujosGuardados.length === 0 ? (
                  <p className={estilos.aviso}>
                    Aún no tienes flujos guardados. Crea uno en la pestaña Flujos y aparecerá aquí para asignarlo a cualquier gesto o voz.
                  </p>
                ) : (
                  <div className={estilos.listaFlujos}>
                    {flujosGuardados.map((f) => {
                      const pasos = f.flujo.nodos.filter((n) => n.plantilla !== "gesto").length;
                      const activo = f.id === flujoElegidoId;
                      return (
                        <div key={f.id} className={[estilos.flujoOpcion, activo ? estilos.flujoOpcionActiva : ""].join(" ")}>
                          <button
                            type="button"
                            className={estilos.flujoOpcionBtn}
                            onClick={() => setFlujoElegidoId(f.id)}
                          >
                            <span className={estilos.flujoOpcionIcono}>
                              <Icon nombre="flujos" tamano={16} />
                            </span>
                            <span className={estilos.flujoOpcionTextos}>
                              <span className={estilos.flujoOpcionNombre}>{f.nombre}</span>
                              <span className={estilos.flujoOpcionMeta}>
                                {pasos} {pasos === 1 ? "paso" : "pasos"} · copia independiente
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            className={estilos.flujoEditarLink}
                            onClick={() => navegar("/flujos", { state: { flujoId: f.id } })}
                          >
                            Editar nodos
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}

            {modoAccion === "tarea" && tipo === "aplicacion" && permitido ? (
              <>
                <div className={estilos.detalleTitulo}>
                  <p className="rotulo">
                    3 · Aplicación
                    {enEscritorio && appsWindows && appsWindows.length > 0 ? ` (${appsWindows.length} en Windows)` : ""}
                  </p>
                  <div className={estilos.detalleAcciones}>
                    {enEscritorio ? (
                      <button
                        type="button"
                        className={estilos.buscarApp}
                        disabled={cargandoApps}
                        onClick={() => cargarAppsWindows(true)}
                      >
                        <Icon nombre="regrabar" tamano={14} />
                        {cargandoApps ? "Escaneando…" : "Recargar"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={estilos.buscarApp}
                      onClick={() => {
                        setMostrarBusquedaApp((v) => !v);
                        setConsultaApp("");
                      }}
                    >
                      <Icon nombre="buscar" tamano={16} />
                      Buscar
                    </button>
                  </div>
                </div>
                {mostrarBusquedaApp || catalogoApps.length > 8 ? (
                  <CampoLinea
                    etiqueta="Buscar aplicación"
                    etiquetaOculta
                    caja
                    valor={consultaApp}
                    onChange={setConsultaApp}
                    placeholder="Buscar entre tus aplicaciones instaladas (ej.: Kiro, Discord, Chrome…)"
                  />
                ) : null}
                {cargandoApps && (!appsWindows || appsWindows.length === 0) ? (
                  <p className={estilos.aviso}>Detectando tus aplicaciones instaladas en Windows y sus íconos…</p>
                ) : (
                  <div className={estilos.apps}>
                    {appsVisibles.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        title={a.nombre}
                        className={[estilos.app, a.id === appId ? estilos.appActiva : ""].join(" ")}
                        aria-pressed={a.id === appId}
                        onClick={() => setAppId(a.id)}
                      >
                        {a.icono ? (
                          <img src={a.icono} alt="" className={estilos.iconoApp} loading="lazy" />
                        ) : (
                          <span className={estilos.monograma}>{a.inicial}</span>
                        )}
                        <span className={estilos.nombreApp}>{a.nombre}</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className={estilos.opciones}>
                  <CampoLinea etiqueta="Abrir con (opcional)" caja valor={argumentos} onChange={setArgumentos} placeholder="Carpeta o archivo, por ejemplo C:\proyectos" />
                  <Selector etiqueta="Si ya está abierta" caja opciones={OPCIONES_SI_ABIERTA} valor={siAbierta} onChange={setSiAbierta} />
                </div>
              </>
            ) : null}

            {modoAccion === "tarea" && tipo === "navegador" ? (
              <>
                <p className="rotulo">3 · Navegador</p>
                <div className={estilos.navegadores}>
                  {NAVEGADORES_DETECTADOS.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      className={[estilos.navegador, n.id === navegadorId ? estilos.navegadorActivo : ""].join(" ")}
                      aria-pressed={n.id === navegadorId}
                      onClick={() => setNavegadorId(n.id)}
                    >
                      <Icon nombre="globo" tamano={24} />
                      {n.nombre}
                    </button>
                  ))}
                </div>

                <div className={estilos.paginas}>
                  <div className={estilos.detalleTitulo}>
                    <p className="rotulo">Páginas a abrir</p>
                    <button type="button" className={estilos.perfil} onClick={() => setPerfil((p) => (p + 1) % PERFILES.length)} aria-label={`Perfil: ${PERFILES[perfil]}. Cambiar`}>
                      Perfil: {PERFILES[perfil]}
                    </button>
                  </div>
                  {urls.map((u, i) => (
                    <div key={i} className={estilos.url}>
                      <span className={estilos.urlNumero}>{i + 1}</span>
                      <input
                        className={estilos.urlEntrada}
                        value={u}
                        aria-label={`Dirección de la página ${i + 1}`}
                        placeholder="https://"
                        onChange={(e) => cambiarUrl(i, e.target.value)}
                      />
                      <button
                        type="button"
                        className={estilos.urlQuitar}
                        aria-label={`Quitar la página ${i + 1}`}
                        onClick={() => setUrls((previas) => previas.filter((_, j) => j !== i))}
                      >
                        <Icon nombre="cerrar" tamano={16} />
                      </button>
                    </div>
                  ))}
                  <button type="button" className={estilos.anadirUrl} onClick={() => setUrls((previas) => [...previas, ""])}>
                    + Añadir otra URL
                  </button>
                </div>

                <div className={estilos.interruptores}>
                  <label className={estilos.interruptorEtiqueta}>
                    <Interruptor activo={ventanaNueva} onChange={setVentanaNueva} etiqueta="Ventana nueva" />
                    Ventana nueva
                  </label>
                  <label className={estilos.interruptorEtiqueta}>
                    <Interruptor activo={incognito} onChange={setIncognito} etiqueta="Modo incógnito" />
                    Modo incógnito
                  </label>
                </div>
              </>
            ) : null}

            {modoAccion === "tarea" && (tipo === "texto" || tipo === "teclado" || tipo === "comando") && permitido ? (
              <>
                <p className="rotulo">3 · {CONFIG_SIMPLE[tipo].titulo}</p>
                <CampoLinea
                  etiqueta={CONFIG_SIMPLE[tipo].etiqueta}
                  caja
                  valor={valorSimple[tipo] ?? ""}
                  onChange={(v) => setValorSimple((previos) => ({ ...previos, [tipo]: v }))}
                  placeholder={CONFIG_SIMPLE[tipo].placeholder}
                />
                {CONFIG_SIMPLE[tipo].aviso ? <p className={estilos.aviso}>{CONFIG_SIMPLE[tipo].aviso}</p> : null}
              </>
            ) : null}

            {modoAccion === "tarea" && tipo === "api" && permitido ? (
              <div className={estilos.apiBloque}>
                <p className="rotulo">3 · Petición API / Webhook</p>
                <div className={estilos.apiFilaUrl}>
                  <select
                    className={estilos.apiMetodo}
                    value={metodoApi}
                    aria-label="Método HTTP"
                    onChange={(e) => setMetodoApi(e.target.value as MetodoApi)}
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                  </select>
                  <input
                    className={estilos.apiUrlEntrada}
                    value={urlApi}
                    spellCheck={false}
                    aria-label="URL del endpoint o webhook"
                    placeholder="https://api.ejemplo.com/recurso o http://localhost:11434/..."
                    onChange={(e) => setUrlApi(e.target.value)}
                  />
                </div>
                <label className={estilos.apiCampo}>
                  <span className="rotulo">Cabeceras (opcional · una por línea o JSON)</span>
                  <textarea
                    className={estilos.apiArea}
                    rows={2}
                    spellCheck={false}
                    placeholder={"Authorization: Bearer tu_token\nContent-Type: application/json"}
                    value={cabecerasApi}
                    onChange={(e) => setCabecerasApi(e.target.value)}
                  />
                </label>
                {metodoApi !== "GET" ? (
                  <label className={estilos.apiCampo}>
                    <span className="rotulo">Cuerpo (JSON o texto)</span>
                    <textarea
                      className={estilos.apiArea}
                      rows={3}
                      spellCheck={false}
                      placeholder={'{"content": "Hola desde Señas Vivas"}'}
                      value={cuerpoApi}
                      onChange={(e) => setCuerpoApi(e.target.value)}
                    />
                  </label>
                ) : null}
                <CampoLinea
                  etiqueta="Campo JSON a extraer (opcional)"
                  caja
                  valor={extraerApi}
                  onChange={setExtraerApi}
                  placeholder="Ej.: fact, data.mensaje o choices.0.message.content"
                />
                <label className={estilos.interruptorEtiqueta}>
                  <Interruptor
                    activo={mostrarRespuestaApi}
                    onChange={setMostrarRespuestaApi}
                    etiqueta="Mostrar respuesta en pantalla"
                  />
                  Mostrar respuesta en pantalla
                </label>
                <p className={estilos.aviso}>
                  Se ejecuta desde el motor local sin bloqueos CORS. Funciona con webhooks (Discord, n8n, Zapier), APIs públicas o servicios locales (Home Assistant, Ollama).
                </p>
              </div>
            ) : null}
          </section>
        </div>

        <aside className={estilos.vista} aria-label="Vista previa del atajo">
          <div className={estilos.resumen}>
            <p className="rotulo">Vista previa</p>
            <p className={estilos.resumenFrase}>{resumen.frase}</p>
            <ol className={estilos.resumenPasos}>
              {resumen.pasos.map((p, i) => (
                <li key={`${i}-${p}`} className={estilos.resumenPaso}>
                  <span className={estilos.resumenNumero}>{i + 1}</span>
                  <span>{p}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className={estilos.divisor} />

          <div className={estilos.probar}>
            <Boton variante="contorno" icono="reproducir" disabled={probando} onClick={() => void probarAhora()}>
              {probando ? "Probando…" : "Probar ahora"}
            </Boton>
            <p className={estilos.probarNota}>
              {comandoVozActual
                ? `O di «${comandoVozActual.frase}» en Atajos`
                : "O haz el gesto frente a la cámara"}
            </p>
          </div>

          <div className={estilos.divisor} />

          <div className={estilos.ajustes}>
            <p className="rotulo">Seguridad de este atajo</p>
            <div className={estilos.ajuste}>
              <span>Confirmar antes de ejecutar</span>
              <Interruptor activo={pedirConfirmacion} onChange={setPedirConfirmacion} etiqueta="Confirmar antes de ejecutar" />
            </div>
            {!esVozSeleccionada ? (
              <>
                <div className={estilos.ajuste}>
                  <span>Sostener el gesto 1 s</span>
                  <Interruptor activo={sostener} onChange={setSostener} etiqueta="Sostener el gesto 1 segundo" />
                </div>
                <div className={estilos.confianzaBloque}>
                  <div className={estilos.confianzaFila}>
                    <label htmlFor="confianza-atajo">Confianza mínima</label>
                    <span className={estilos.confianzaValor}>{formatearDecimal(confianza / 100)}</span>
                  </div>
                  <input
                    id="confianza-atajo"
                    className={estilos.rango}
                    type="range"
                    min={50}
                    max={99}
                    value={confianza}
                    style={{ "--llenado": `${((confianza - 50) / 49) * 100}%` } as CSSProperties}
                    onChange={(e) => setConfianza(Number(e.target.value))}
                  />
                </div>
              </>
            ) : null}
            {accionActualGuardada ? (
              <button type="button" className={estilos.quitarTareaBtn} onClick={quitarAccionAsignada}>
                Quitar tarea asignada (mantener {esVozSeleccionada ? "voz" : "gesto"})
              </button>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
