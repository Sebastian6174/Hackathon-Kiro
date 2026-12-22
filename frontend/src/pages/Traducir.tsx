// Tareas 6 y 15 · spec frontend-app · pantalla "1 · Traducir": cámara real, reconocimiento de señas con el backend,
// frase en español (LLM) y lectura en voz alta. Sin datos de ejemplo: si el backend no responde se muestra el error.
import { AnimatePresence, motion } from "framer-motion";
import { Fragment, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ErrorApi, formarFrase, reconocer } from "../api/client";
import type { ResultadoReconocer, Secuencia } from "../api/types";
import { construirCssFilter, PRESETS_CAMARA } from "../camera/filtrosCamara";
import { useSignCapture } from "../camera/useSignCapture";
import { CameraView } from "../components/camara/CameraView";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { BarraValor } from "../components/ui/BarraValor";
import { Boton } from "../components/ui/Boton";
import { useCerrarAlExterior } from "../hooks/useCerrarAlExterior";
import { iniciarCamaraVirtual, type SesionCamaraVirtualWeb } from "../lib/camaraVirtual";
import { agregarGlosa, esFalloDeConexion, mejorCandidato, mensajeDeError } from "../lib/senas";
import { formatearDecimal } from "../lib/texto";
import { detenerVoz, hablar, precargarVoz } from "../speech/speak";
import { useAppState } from "../state/AppState";
import estilos from "./Traducir.module.css";

interface Fallo {
  mensaje: string;
  /** Si hay, se muestra «Reintentar». */
  reintentar?: () => void;
}

const MENSAJE_CORTA = "La seña fue muy corta, repítela.";

export function Traducir() {
  const navegar = useNavigate();
  const {
    historial,
    agregarHistorial,
    avisar,
    modoVideollamada,
    setModoVideollamada,
    salidaVideollamadaId,
    salidaVideollamadaNombre,
    autoHablarVideollamada,
    camaraVirtualActiva,
    setCamaraVirtualActiva,
    camaraVirtualSubtitulos,
    camaraVirtualPuntos,
    camaraVirtualCalidad,
    filtrosCamara,
    aplicarPresetCamara,
  } = useAppState();
  const [capturando, setCapturando] = useState(false);
  const captura = useSignCapture({
    modo: "pausa",
    activo: capturando,
    filtros: filtrosCamara,
    // Durante Cámara Virtual limita MediaPipe a 16 FPS para dejar la GPU libre para Google Meet a 30 FPS.
    maxFpsDeteccion: camaraVirtualActiva ? 16 : 0,
    pausaMs: 550,
    pausaQuietudMs: 1100,
    maxDuracionMs: 4500,
    maxCuadrosSalida: 48,
    minCuadrosParaDescarte: 5,
  });
  const { onSegmento, onDescarte } = captura;

  const [glosas, setGlosas] = useState<string[]>([]);
  const [ultimo, setUltimo] = useState<ResultadoReconocer | null>(null);
  const [reconociendo, setReconociendo] = useState(false);
  const [frase, setFrase] = useState("");
  const [formando, setFormando] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [dispositivoCamVirtual, setDispositivoCamVirtual] = useState<string>("");
  const [menuLuzAbierto, setMenuLuzAbierto] = useState(false);
  const [menuLuzArriba, setMenuLuzArriba] = useState(true);
  const refMenuLuz = useRef<HTMLDivElement>(null);
  const idListaLuz = useId();
  useCerrarAlExterior(refMenuLuz, menuLuzAbierto, () => setMenuLuzAbierto(false));

  const alternarMenuLuz = () => {
    if (!menuLuzAbierto && refMenuLuz.current) {
      const rect = refMenuLuz.current.getBoundingClientRect();
      const espacioAbajo = window.innerHeight - rect.bottom;
      setMenuLuzArriba(espacioAbajo < 260);
    }
    setMenuLuzAbierto((v) => !v);
  };

  const capturandoRef = useRef(false);
  const ignorarDescarteHastaRef = useRef(0);
  const glosasRef = useRef<string[]>([]);
  const cola = useRef<Promise<void>>(Promise.resolve());
  const montado = useRef(true);
  const ultimaAutoHabladaRef = useRef("");
  const ultimaHistorialRef = useRef("");
  const sesionCamVirtualRef = useRef<SesionCamaraVirtualWeb | null>(null);
  const datosSubtitulosRef = useRef({
    frase,
    glosas,
    mostrarPuntos: camaraVirtualPuntos,
    mostrarSubtitulos: camaraVirtualSubtitulos,
    filtroCss: construirCssFilter(filtrosCamara),
  });
  datosSubtitulosRef.current = {
    frase,
    glosas,
    mostrarPuntos: camaraVirtualPuntos,
    mostrarSubtitulos: camaraVirtualSubtitulos,
    filtroCss: construirCssFilter(filtrosCamara),
  };

  // Transmite el video de la webcam + subtítulos LSC en vivo hacia la Cámara Virtual (OBS Virtual Camera).
  useEffect(() => {
    if (!camaraVirtualActiva) {
      sesionCamVirtualRef.current?.detener();
      sesionCamVirtualRef.current = null;
      setDispositivoCamVirtual("");
      return;
    }

    const sesion = iniciarCamaraVirtual({
      videoEl: () => captura.videoRef.current,
      cuadroEl: () => captura.cuadroRef.current,
      obtenerDatos: () => datosSubtitulosRef.current,
      calidad: camaraVirtualCalidad,
      onListo: ({ dispositivo }) => {
        if (!montado.current) return;
        setDispositivoCamVirtual(dispositivo);
        avisar(`Cámara virtual activa en «${dispositivo}».`);
      },
      onError: (mensaje) => {
        if (!montado.current) return;
        setDispositivoCamVirtual("");
        setCamaraVirtualActiva(false);
        avisar(mensaje);
      },
      onCerrar: () => {
        if (montado.current) setDispositivoCamVirtual("");
      },
    });
    sesionCamVirtualRef.current = sesion;

    return () => {
      sesion.detener();
      if (sesionCamVirtualRef.current === sesion) {
        sesionCamVirtualRef.current = null;
      }
    };
  }, [camaraVirtualActiva, camaraVirtualCalidad, captura.videoRef, captura.cuadroRef, avisar, setCamaraVirtualActiva]);

  const fijarGlosas = useCallback((siguientes: string[]) => {
    glosasRef.current = siguientes;
    setGlosas(siguientes);
  }, []);

  const registrarEnHistorialUnaVez = useCallback(
    (texto: string) => {
      const limpio = texto.trim();
      if (!limpio || limpio === ultimaHistorialRef.current) return;
      ultimaHistorialRef.current = limpio;
      agregarHistorial(limpio);
    },
    [agregarHistorial],
  );

  // Precarga el audio en paralelo apenas cambia la frase (así al reproducir suena en 0 ms).
  useEffect(() => {
    const limpia = frase.trim();
    if (!limpia) return;
    precargarVoz(limpia);
  }, [frase]);

  // En modo videollamada con lectura automática, espera brevemente por si encadenas otra seña,
  // reproduce el audio ya precargado, guarda en «Antes» y limpia las glosas actuales.
  useEffect(() => {
    const limpia = frase.trim();
    if (!modoVideollamada || !autoHablarVideollamada || !limpia) return;
    if (captura.grabando || reconociendo || formando) return;
    if (limpia === ultimaAutoHabladaRef.current) return;
    const temporizador = window.setTimeout(() => {
      if (!montado.current) return;
      ultimaAutoHabladaRef.current = limpia;
      registrarEnHistorialUnaVez(limpia);
      fijarGlosas([]);
      setLeyendo(true);
      void hablar(limpia, () => {
        if (montado.current) setLeyendo(false);
      });
    }, 550);
    return () => window.clearTimeout(temporizador);
  }, [
    frase,
    modoVideollamada,
    autoHablarVideollamada,
    captura.grabando,
    reconociendo,
    formando,
    registrarEnHistorialUnaVez,
    fijarGlosas,
  ]);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      detenerVoz();
    };
  }, []);

  // ---------------------------------------------------------------- frase
  const formar = async (guardarEnHistorial = true): Promise<void> => {
    const lista = glosasRef.current;
    if (lista.length === 0) return;
    setFormando(true);
    setFallo(null);
    try {
      const r = await formarFrase({ glosas: lista });
      if (!montado.current) return;
      setFrase(r.frase);
      if (guardarEnHistorial) agregarHistorial(r.frase);
    } catch (e) {
      if (!montado.current) return;
      setFallo({
        mensaje: esFalloDeConexion(e)
          ? "No pudimos conectar con el servidor para formar la frase."
          : mensajeDeError(e, "No se pudo formar la frase."),
        reintentar: () => void accionesRef.current.formar(guardarEnHistorial),
      });
    } finally {
      if (montado.current) setFormando(false);
    }
  };

  // ---------------------------------------------------------------- reconocimiento
  const reconocerSecuencia = async (secuencia: Secuencia): Promise<void> => {
    if (!montado.current) return;
    setReconociendo(true);
    try {
      const r = await reconocer(secuencia);
      if (!montado.current) return;
      setUltimo(r);
      setFallo(null);
      const mejor = mejorCandidato(r.estado, r.candidatos);
      if (mejor) {
        ultimaAutoHabladaRef.current = "";
        const siguientes = agregarGlosa(glosasRef.current, mejor.glosa);
        fijarGlosas(siguientes);
        // Actualiza la traducción en vivo de inmediato sin esperar a detener la captura.
        void accionesRef.current.formar(false);
      }
    } catch (e) {
      if (!montado.current) return;
      if (e instanceof ErrorApi && e.codigo === "secuencia_corta") {
        setFallo({ mensaje: MENSAJE_CORTA });
      } else {
        setFallo({
          mensaje: esFalloDeConexion(e)
            ? "No pudimos conectar con el servidor. Revisa que esté encendido."
            : mensajeDeError(e, "No se pudo reconocer la seña."),
          reintentar: () => {
            cola.current = cola.current.then(() => accionesRef.current.reconocerSecuencia(secuencia));
          },
        });
      }
    } finally {
      if (montado.current) setReconociendo(false);
    }
  };

  // Los receptores de la cámara usan siempre la versión más reciente de estas funciones.
  const accionesRef = useRef({ formar, reconocerSecuencia });
  useEffect(() => {
    accionesRef.current = { formar, reconocerSecuencia };
  });

  useEffect(() => {
    const quitarSegmento = onSegmento((secuencia) => {
      if (!capturandoRef.current) return;
      cola.current = cola.current.then(() => accionesRef.current.reconocerSecuencia(secuencia));
    });
    const quitarDescarte = onDescarte(() => {
      // Ignora los primeros 800 ms tras pulsar grabar (cuando el usuario suelta el mouse para levantar las manos).
      if (!capturandoRef.current || performance.now() < ignorarDescarteHastaRef.current) return;
      setFallo({ mensaje: MENSAJE_CORTA });
    });
    return () => {
      quitarSegmento();
      quitarDescarte();
    };
  }, [onSegmento, onDescarte]);

  const alternarCaptura = () => {
    if (capturando) {
      // Si el usuario acababa de hacer una seña y pulsó detener antes de los 550 ms, la cerramos y reconocemos primero.
      if (captura.grabando) {
        captura.reconocerAhora();
      }
      capturandoRef.current = false;
      setCapturando(false);
      // Espera a que terminen los reconocimientos en curso y forma la frase con lo capturado.
      cola.current = cola.current.then(() => (montado.current ? accionesRef.current.formar() : undefined));
    } else {
      captura.reiniciar();
      ignorarDescarteHastaRef.current = performance.now() + 800;
      capturandoRef.current = true;
      setCapturando(true);
      setFallo(null);
    }
  };

  const limpiar = () => {
    detenerVoz();
    setLeyendo(false);
    fijarGlosas([]);
    setFrase("");
    setUltimo(null);
    setFallo(null);
  };

  // ---------------------------------------------------------------- voz y copia
  const leerEnVozAlta = () => {
    const limpia = frase.trim();
    if (!limpia) return;
    ultimaAutoHabladaRef.current = limpia;
    registrarEnHistorialUnaVez(limpia);
    // Una vez reproducida, limpiamos las glosas en curso para que la siguiente seña arranque una frase nueva.
    fijarGlosas([]);
    setLeyendo(true);
    void hablar(limpia, () => {
      if (montado.current) setLeyendo(false);
    });
  };

  const copiar = async () => {
    if (!frase.trim()) return;
    try {
      await navigator.clipboard.writeText(frase);
      setCopiado(true);
      avisar("Frase copiada");
      window.setTimeout(() => setCopiado(false), 1600);
    } catch {
      avisar("No se pudo copiar. Selecciona el texto y usa Ctrl + C.");
    }
  };

  // ---------------------------------------------------------------- mensajes de estado de la captura
  const estadoCaptura = (() => {
    if (!capturando) return "Pulsa «Iniciar captura» para empezar a traducir tus señas.";
    if (captura.error) return captura.error;
    if (captura.cargando) return "Cargando el modelo de manos…";
    if (!captura.listo) return "Esperando la cámara…";
    if (reconociendo) return "Interpretando la seña…";
    if (captura.manosDetectadas === 0) return "No veo tus manos. Ponlas frente a la cámara.";
    if (captura.grabando) return "Capturando seña… haz una breve pausa o baja las manos para interpretarla.";
    return "Haz una seña frente a la cámara.";
  })();
  const hayProblemaCaptura = capturando && captura.error !== null;
  const mejor = ultimo ? mejorCandidato(ultimo.estado, ultimo.candidatos) : null;
  const desconocida = ultimo?.estado === "desconocida";
  const presetActualNombre =
    PRESETS_CAMARA.find((p) => p.id === filtrosCamara.preset)?.nombre ?? "Personalizado";

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="LSC → Español"
        titulo="Traducir"
        acciones={
          <span className={estilos.ajusteFijo}>
            <span className={estilos.ajusteNombre}>Fin de seña:</span>
            <span className={estilos.ajusteValor}>bajar manos (0,5 s) o quietud (1 s)</span>
          </span>
        }
      />

      <div className={estilos.cuerpo}>
        <div className={estilos.columnaCamara}>
          <CameraView
            variante="traducir"
            rotuloExtra={capturando ? "capturando" : "en pausa"}
            videoRef={captura.videoRef}
            cuadroRef={captura.cuadroRef}
            manosDetectadas={captura.manosDetectadas}
            cargandoModelo={captura.cargando}
          />

          <div className={estilos.captura}>
            <motion.button
              type="button"
              className={[estilos.botonCaptura, capturando ? estilos.botonCapturaActivo : ""].join(" ")}
              onClick={alternarCaptura}
              disabled={!capturando && !captura.listo}
              aria-pressed={capturando}
              aria-label={
                capturando
                  ? "Detener captura de señas y formar frase"
                  : "Iniciar captura de señas frente a la cámara"
              }
              title={!capturando && !captura.listo ? "Activa la cámara y espera a que cargue el modelo" : undefined}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
            >
              <span className={capturando ? estilos.iconoDetener : estilos.iconoGrabar} aria-hidden="true" />
              <span>{capturando ? "Detener captura" : "Iniciar captura"}</span>
            </motion.button>

            <div className={estilos.glosasBloque}>
              <p className="rotulo">{capturando ? "Capturando · glosas reconocidas" : "Glosas reconocidas"}</p>
              {glosas.length > 0 ? (
                <p className={estilos.glosasLista} aria-live="polite">
                  {glosas.map((g, i) => (
                    <Fragment key={`${i}-${g}`}>
                      {i > 0 ? (
                        <span className={estilos.separador} aria-hidden="true">
                          /
                        </span>
                      ) : null}
                      <motion.span className={estilos.glosa} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                        {g.replace(/_/g, " ")}
                      </motion.span>
                    </Fragment>
                  ))}
                </p>
              ) : null}
              <p className={hayProblemaCaptura ? estilos.glosasError : estilos.glosasVacio} role={hayProblemaCaptura ? "alert" : "status"}>
                {estadoCaptura}
              </p>
            </div>
            {capturando && captura.grabando ? (
              <Boton variante="contorno" compacto onClick={captura.reconocerAhora}>
                Reconocer ya
              </Boton>
            ) : null}
          </div>

          {fallo ? (
            <div className={estilos.fallo} role="alert">
              <span>{fallo.mensaje}</span>
              {fallo.reintentar ? (
                <Boton variante="acento" compacto icono="regrabar" onClick={fallo.reintentar}>
                  Reintentar
                </Boton>
              ) : null}
            </div>
          ) : null}

          {ultimo ? (
            <div className={estilos.bloque}>
              <p className="rotulo">{desconocida ? "Última seña" : "Más parecidas a la última seña"}</p>
              {desconocida ? (
                <div className={estilos.desconocida}>
                  <p className={estilos.desconocidaTitulo}>No conozco esta seña</p>
                  <Link to="/registrar" className={estilos.enlace}>
                    Enséñamela
                  </Link>
                </div>
              ) : (
                <ul className={estilos.candidatos}>
                  {ultimo.candidatos.map((c) => (
                    <li key={c.sena_id} className={estilos.candidato}>
                      <span className={[estilos.candidatoGlosa, c.sena_id === mejor?.sena_id ? estilos.candidatoMejor : ""].join(" ")}>{c.glosa}</span>
                      <BarraValor valor={c.confianza} alto={4} etiqueta={`Confianza de ${c.glosa}`} />
                      <span className={estilos.candidatoValor}>{formatearDecimal(c.confianza)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className={estilos.nota}>
                Una seña se acepta cuando su distancia coseno es de {formatearDecimal(ultimo.umbral)} o menos, es decir, con una confianza de{" "}
                {formatearDecimal(1 - ultimo.umbral)} o más. Si no llega, el sistema dice que no la conoce.
              </p>
            </div>
          ) : null}
        </div>

        <div className={estilos.columnaTraduccion}>
          <div className={estilos.traduccion}>
            <p className="rotulo">Traducción</p>
            {frase ? (
              <motion.p className={estilos.frase} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} aria-live="polite">
                {frase}
              </motion.p>
            ) : (
              <p className={estilos.fraseVacia}>
                {formando ? "Formando la frase…" : "Aquí aparecerá la traducción de tus señas."}
              </p>
            )}
            <div className={estilos.acciones}>
              <Boton variante="acento" compacto disabled={glosas.length === 0 || formando} onClick={() => void formar()}>
                {formando ? "Formando…" : "Formar frase"}
              </Boton>
              <Boton variante="claro" compacto icono={leyendo ? "volumen" : undefined} disabled={!frase.trim()} onClick={leerEnVozAlta}>
                {leyendo ? "Leyendo…" : "Leer en voz alta"}
              </Boton>
              <Boton variante="fantasma" compacto disabled={!frase.trim()} onClick={() => void copiar()}>
                {copiado ? "¡Copiado!" : "Copiar"}
              </Boton>
              <Boton variante="fantasma" compacto disabled={glosas.length === 0 && !frase && !ultimo} onClick={limpiar}>
                Limpiar
              </Boton>
            </div>
          </div>

          {historial.length > 0 ? (
            <div className={estilos.bloque}>
              <p className="rotulo">Antes</p>
              <div className={estilos.historial}>
                <AnimatePresence initial={false}>
                  {historial.map((h) => (
                    <motion.div
                      key={h.id}
                      layout
                      className={estilos.historialFila}
                      initial={{ opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                    >
                      <button type="button" className={estilos.historialTexto} onClick={() => setFrase(h.texto)} title="Usar esta frase">
                        {h.texto}
                      </button>
                      <span className={estilos.hora}>{h.hora}</span>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* ---------- Barra inferior discreta: transmisión a videollamadas e iluminación ---------- */}
      <section className={estilos.barraControles} aria-label="Controles de transmisión e iluminación">
        <div className={estilos.grupoControles}>
          <span className={estilos.etiquetaGrupo}>Videollamada</span>
          <div className={estilos.botonesGrupo}>
            <button
              type="button"
              aria-pressed={modoVideollamada}
              className={[
                estilos.botonControl,
                modoVideollamada ? estilos.botonControlActivo : "",
              ].join(" ")}
              onClick={() => {
                if (modoVideollamada) {
                  setModoVideollamada(false);
                  avisar("Voz en videollamada pausada.");
                } else if (salidaVideollamadaId) {
                  setModoVideollamada(true);
                  avisar(`Enviando voz traducida a «${salidaVideollamadaNombre || "micrófono virtual"}».`);
                } else {
                  navegar("/ajustes?tab=voz");
                }
              }}
              title={
                modoVideollamada
                  ? `Enviando tu voz traducida hacia ${salidaVideollamadaNombre || "micrófono virtual"} (clic para desactivar)`
                  : "Envía tu voz traducida al micrófono virtual de Google Meet, Teams o Zoom"
              }
            >
              <Icon nombre="microfono" tamano={15} />
              <span>Enviar voz a llamada</span>
              {modoVideollamada ? <Icon nombre="check" tamano={13} className={estilos.iconoEstado} /> : null}
            </button>

            <button
              type="button"
              aria-pressed={camaraVirtualActiva}
              className={[
                estilos.botonControl,
                camaraVirtualActiva ? estilos.botonControlActivo : "",
              ].join(" ")}
              onClick={() => {
                if (camaraVirtualActiva) {
                  setCamaraVirtualActiva(false);
                  avisar("Cámara virtual detenida.");
                } else {
                  setCamaraVirtualActiva(true);
                }
              }}
              title={
                camaraVirtualActiva
                  ? `Transmitiendo video con subtítulos hacia ${dispositivoCamVirtual || "Cámara virtual"} (clic para detener)`
                  : "Transmite tu cámara con subtítulos en vivo hacia Google Meet, Teams o Zoom"
              }
            >
              <Icon nombre="video" tamano={15} />
              <span>
                {camaraVirtualActiva && !dispositivoCamVirtual
                  ? "Conectando cámara…"
                  : "Cámara con subtítulos"}
              </span>
              {camaraVirtualActiva && dispositivoCamVirtual ? (
                <Icon nombre="check" tamano={13} className={estilos.iconoEstado} />
              ) : null}
            </button>
          </div>
        </div>

        <span className={estilos.divisorBarra} aria-hidden="true" />

        <div className={estilos.grupoControles}>
          <span className={estilos.etiquetaGrupo}>Iluminación</span>
          <div className={estilos.selectorLuz} ref={refMenuLuz}>
            <button
              type="button"
              className={[
                estilos.selectLuzBoton,
                menuLuzAbierto ? estilos.selectLuzAbierto : "",
                filtrosCamara.preset !== "natural" ? estilos.selectLuzConFiltro : "",
              ].join(" ")}
              aria-haspopup="listbox"
              aria-expanded={menuLuzAbierto}
              aria-controls={idListaLuz}
              aria-label={`Perfil de iluminación de cámara: ${presetActualNombre}. Pulsa para cambiar.`}
              onClick={alternarMenuLuz}
            >
              <Icon nombre="sol" tamano={15} />
              <span className={estilos.selectLuzValor}>{presetActualNombre}</span>
              <Icon
                nombre="chevronAbajo"
                tamano={15}
                className={[estilos.selectChevron, menuLuzAbierto ? estilos.selectChevronAbierto : ""].join(" ")}
              />
            </button>
            <AnimatePresence>
              {menuLuzAbierto ? (
                <motion.ul
                  id={idListaLuz}
                  role="listbox"
                  aria-label="Perfil de iluminación de cámara"
                  className={[
                    estilos.menuLuz,
                    menuLuzArriba ? estilos.menuLuzArriba : estilos.menuLuzAbajo,
                  ].join(" ")}
                  initial={{ opacity: 0, y: menuLuzArriba ? 4 : -4, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: menuLuzArriba ? 4 : -4, scale: 0.98 }}
                  transition={{ duration: 0.14 }}
                >
                  {PRESETS_CAMARA.map((preset) => {
                    const seleccionado = filtrosCamara.preset === preset.id;
                    return (
                      <li key={preset.id} role="option" aria-selected={seleccionado}>
                        <button
                          type="button"
                          className={[
                            estilos.opcionLuz,
                            seleccionado ? estilos.opcionLuzActiva : "",
                          ].join(" ")}
                          onClick={() => {
                            aplicarPresetCamara(preset.id);
                            setMenuLuzAbierto(false);
                            avisar(`Iluminación: ${preset.nombre}`);
                          }}
                        >
                          <div className={estilos.opcionLuzTextos}>
                            <span className={estilos.opcionLuzNombre}>{preset.nombre}</span>
                            <span className={estilos.opcionLuzDesc}>{preset.descripcion}</span>
                          </div>
                          {seleccionado ? <Icon nombre="check" tamano={14} className={estilos.iconoEstado} /> : null}
                        </button>
                      </li>
                    );
                  })}
                </motion.ul>
              ) : null}
            </AnimatePresence>
          </div>
        </div>

        <Link to="/ajustes?tab=voz" className={estilos.enlaceAjustesBarra}>
          <Icon nombre="ajustes" tamano={14} />
          <span>Ajustes</span>
        </Link>
      </section>
    </div>
  );
}
