// Tareas 6 y 15 · spec frontend-app · pantalla "1 · Traducir": cámara real, reconocimiento de señas con el backend,
// frase en español (LLM) y lectura en voz alta. Sin datos de ejemplo: si el backend no responde se muestra el error.
import { AnimatePresence, motion } from "framer-motion";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ErrorApi, formarFrase, reconocer } from "../api/client";
import type { ResultadoReconocer, Secuencia } from "../api/types";
import { useSignCapture } from "../camera/useSignCapture";
import { CameraView } from "../components/camara/CameraView";
import { PageHeader } from "../components/layout/PageHeader";
import { BarraValor } from "../components/ui/BarraValor";
import { Boton } from "../components/ui/Boton";
import { agregarGlosa, esFalloDeConexion, mejorCandidato, mensajeDeError } from "../lib/senas";
import { formatearDecimal } from "../lib/texto";
import { detenerVoz, hablar } from "../speech/speak";
import { useAppState } from "../state/AppState";
import estilos from "./Traducir.module.css";

interface Fallo {
  mensaje: string;
  /** Si hay, se muestra «Reintentar». */
  reintentar?: () => void;
}

const MENSAJE_CORTA = "La seña fue muy corta, repítela.";

export function Traducir() {
  const { historial, agregarHistorial, avisar } = useAppState();
  const captura = useSignCapture({
    modo: "pausa",
    pausaMs: 350,
    pausaQuietudMs: 420,
    maxDuracionMs: 3200,
    maxCuadrosSalida: 48,
  });
  const { onSegmento, onDescarte } = captura;

  const [capturando, setCapturando] = useState(false);
  const [glosas, setGlosas] = useState<string[]>([]);
  const [ultimo, setUltimo] = useState<ResultadoReconocer | null>(null);
  const [reconociendo, setReconociendo] = useState(false);
  const [frase, setFrase] = useState("");
  const [formando, setFormando] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [fallo, setFallo] = useState<Fallo | null>(null);

  const capturandoRef = useRef(false);
  const glosasRef = useRef<string[]>([]);
  const cola = useRef<Promise<void>>(Promise.resolve());
  const montado = useRef(true);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      detenerVoz();
    };
  }, []);

  const fijarGlosas = (siguientes: string[]) => {
    glosasRef.current = siguientes;
    setGlosas(siguientes);
  };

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
      if (capturandoRef.current) setFallo({ mensaje: MENSAJE_CORTA });
    });
    return () => {
      quitarSegmento();
      quitarDescarte();
    };
  }, [onSegmento, onDescarte]);

  const alternarCaptura = () => {
    if (capturando) {
      capturandoRef.current = false;
      setCapturando(false);
      // Espera a que terminen los reconocimientos en curso y forma la frase con lo capturado.
      cola.current = cola.current.then(() => (montado.current ? accionesRef.current.formar() : undefined));
    } else {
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
    if (!frase.trim()) return;
    setLeyendo(true);
    void hablar(frase, () => {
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
    if (!capturando) return "Pulsa el botón para empezar a capturar.";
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

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="LSC → Español"
        titulo="Traducir"
        acciones={
          <div className={estilos.ajustesRapidos}>
            <span className={estilos.ajusteFijo}>
              <span className={estilos.ajusteNombre}>Fin de seña:</span>
              <span className={estilos.ajusteValor}>pausa de 0,4 s o manos quietas</span>
            </span>
          </div>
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
              className={estilos.grabar}
              onClick={alternarCaptura}
              disabled={!capturando && !captura.listo}
              aria-pressed={capturando}
              aria-label={capturando ? "Detener la captura" : "Empezar a capturar señas"}
              title={!capturando && !captura.listo ? "Activa la cámara y espera a que cargue el modelo" : undefined}
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
            >
              {capturando ? (
                <motion.span
                  className={estilos.grabarAnillo}
                  animate={{ scale: [1, 1.35], opacity: [0.7, 0] }}
                  transition={{ duration: 1.4, repeat: Infinity, ease: "easeOut" }}
                />
              ) : null}
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={capturando ? "detener" : "grabar"}
                  className={capturando ? estilos.detener : estilos.punto}
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.4, opacity: 0 }}
                  transition={{ duration: 0.12 }}
                />
              </AnimatePresence>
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
                        {g}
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
    </div>
  );
}
