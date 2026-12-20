// Tareas 7 y 15 · spec frontend-app · pantalla "2 · Registrar seña":
// permite grabar Palabras (LSC), Gestos de atajo (cámara) y Comandos de voz (micrófono + frase hablada).
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { crearGesto, crearSena } from "../api/client";
import type { Secuencia, SenaCreada } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { useSignCapture } from "../camera/useSignCapture";
import { CameraView } from "../components/camara/CameraView";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { CampoLinea } from "../components/ui/CampoLinea";
import { Segmentado } from "../components/ui/Segmentado";
import { Selector } from "../components/ui/Selector";
import { CATEGORIAS } from "../data/mock";
import {
  blobADataUrl,
  crearReconocimientoVoz,
  guardarComandoVoz,
  reproducirComandoVoz,
  type ReconocimientoVozWeb,
} from "../lib/comandosVoz";
import {
  detenerEscuchaVozWindows,
  esAppEscritorio,
  iniciarEscuchaVozWindows,
  leerEventosVozWindows,
} from "../lib/escritorio";
import { mensajePlayground } from "../lib/playground";
import { dominioDeCategoria, esFalloDeConexion, glosaValida, mensajeDeError, normalizarGlosa } from "../lib/senas";
import { useAppState } from "../state/AppState";
import estilos from "./RegistrarSena.module.css";

const MUESTRAS_TOTALES = 5;
const MENSAJE_CORTA = "Esa muestra fue muy corta o no se vieron tus manos, y no se contó. Grábala otra vez.";
const MENSAJE_GLOSA = "La glosa solo puede tener letras, números, guion y guion bajo (hasta 40 caracteres).";

type Uso = "palabra" | "gesto" | "voz";

export function RegistrarSena() {
  const navegar = useNavigate();
  const { avisar } = useAppState();
  const captura = useSignCapture({ modo: "boton" });
  const { onSegmento, onDescarte, grabando } = captura;
  const [uso, setUso] = useState<Uso>("palabra");
  const [glosa, setGlosa] = useState("");
  const [categoria, setCategoria] = useState<string>(CATEGORIAS[0]);
  const [muestras, setMuestras] = useState<Secuencia[]>([]);
  const [avisoMuestra, setAvisoMuestra] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState<{ mensaje: string; conexion: boolean } | null>(null);
  const [creada, setCreada] = useState<SenaCreada | null>(null);

  // Estado del grabador de comando de voz.
  const [fraseVoz, setFraseVoz] = useState("");
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null);
  const [grabandoVoz, setGrabandoVoz] = useState(false);
  const [oyendoVoz, setOyendoVoz] = useState(false);
  const [errorVoz, setErrorVoz] = useState<string | null>(null);
  const grabadorRef = useRef<MediaRecorder | null>(null);
  const streamVozRef = useRef<MediaStream | null>(null);
  const reconocimientoRef = useRef<ReconocimientoVozWeb | null>(null);
  const pollVozRef = useRef<number | null>(null);
  const fragmentosRef = useRef<Blob[]>([]);
  const detenerReproduccionRef = useRef<(() => void) | null>(null);

  const limpiarRecursosVoz = () => {
    if (pollVozRef.current !== null) {
      window.clearInterval(pollVozRef.current);
      pollVozRef.current = null;
    }
    if (esAppEscritorio()) void detenerEscuchaVozWindows();
    try {
      reconocimientoRef.current?.stop();
    } catch {
      /* ignorar */
    }
    reconocimientoRef.current = null;
    if (grabadorRef.current && grabadorRef.current.state !== "inactive") {
      try {
        grabadorRef.current.stop();
      } catch {
        /* ignorar */
      }
    }
    grabadorRef.current = null;
    streamVozRef.current?.getTracks().forEach((t) => t.stop());
    streamVozRef.current = null;
    detenerReproduccionRef.current?.();
    detenerReproduccionRef.current = null;
    setGrabandoVoz(false);
    setOyendoVoz(false);
  };

  useEffect(() => () => limpiarRecursosVoz(), []);

  useEffect(() => {
    const quitarSegmento = onSegmento((secuencia) => {
      setAvisoMuestra(null);
      setMuestras((previas) => (previas.length >= MUESTRAS_TOTALES ? previas : [...previas, secuencia]));
    });
    const quitarDescarte = onDescarte(() => {
      setAvisoMuestra(MENSAJE_CORTA);
    });
    return () => {
      quitarSegmento();
      quitarDescarte();
    };
  }, [onSegmento, onDescarte]);

  const grabadas = muestras.length;
  const completas = grabadas >= MUESTRAS_TOTALES;
  const muestraActual = Math.min(grabadas + 1, MUESTRAS_TOTALES);
  const esGesto = uso === "gesto";
  const esVoz = uso === "voz";

  const alternarGrabacion = () => {
    if (completas) return;
    setAvisoMuestra(null);
    if (grabando) captura.terminar();
    else captura.iniciar();
  };

  const rehacer = () => {
    setMuestras([]);
    setAvisoMuestra(null);
    setErrorGuardar(null);
  };

  const iniciarGrabacionVoz = async () => {
    setErrorVoz(null);
    setErrorGuardar(null);
    detenerReproduccionRef.current?.();
    detenerReproduccionRef.current = null;
    setOyendoVoz(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorVoz("Este navegador no permite acceder al micrófono. Puedes escribir la frase manualmente.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamVozRef.current = stream;
      fragmentosRef.current = [];

      let grabador: MediaRecorder;
      try {
        grabador = new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      } catch {
        grabador = new MediaRecorder(stream);
      }
      grabadorRef.current = grabador;
      grabador.ondataavailable = (ev) => {
        if (ev.data.size > 0) fragmentosRef.current.push(ev.data);
      };
      grabador.onstop = () => {
        const blob = new Blob(fragmentosRef.current, { type: grabador.mimeType || "audio/webm" });
        stream.getTracks().forEach((t) => t.stop());
        streamVozRef.current = null;
        if (blob.size > 0) {
          void blobADataUrl(blob)
            .then((url) => setAudioDataUrl(url))
            .catch(() => setErrorVoz("No se pudo procesar el audio grabado."));
        }
      };
      grabador.start();
      setGrabandoVoz(true);

      // En escritorio Windows usamos el dictado nativo offline (System.Speech); en navegador, Web Speech API.
      if (esAppEscritorio()) {
        void iniciarEscuchaVozWindows([])
          .then(() => {
            pollVozRef.current = window.setInterval(() => {
              void leerEventosVozWindows()
                .then((res) => {
                  const ultimo = res.eventos[res.eventos.length - 1];
                  if (ultimo?.texto) {
                    const limpio = ultimo.texto.trim();
                    if (limpio) {
                      setFraseVoz(limpio);
                      setGlosa((prev) => (prev.trim() ? prev : limpio.slice(0, 40)));
                    }
                  }
                })
                .catch(() => undefined);
            }, 250);
          })
          .catch(() => undefined);
      } else {
        const rec = crearReconocimientoVoz();
        if (rec) {
          rec.continuous = false;
          rec.interimResults = true;
          rec.onresult = (ev) => {
            let texto = "";
            for (let i = 0; i < ev.results.length; i += 1) {
              texto += ev.results[i]?.[0]?.transcript ?? "";
            }
            const limpio = texto.trim();
            if (limpio) {
              setFraseVoz(limpio);
              setGlosa((prev) => (prev.trim() ? prev : limpio.slice(0, 40)));
            }
          };
          rec.onerror = () => undefined;
          try {
            rec.start();
            reconocimientoRef.current = rec;
          } catch {
            /* si SpeechRecognition no arranca, igual queda el audio grabado */
          }
        }
      }
    } catch {
      setErrorVoz("No tenemos permiso para usar el micrófono. Actívalo o escribe la frase manualmente.");
      setGrabandoVoz(false);
    }
  };

  const detenerGrabacionVoz = () => {
    if (pollVozRef.current !== null) {
      window.clearInterval(pollVozRef.current);
      pollVozRef.current = null;
    }
    if (esAppEscritorio()) void detenerEscuchaVozWindows();
    try {
      reconocimientoRef.current?.stop();
    } catch {
      /* ignorar */
    }
    reconocimientoRef.current = null;
    if (grabadorRef.current && grabadorRef.current.state !== "inactive") {
      grabadorRef.current.stop();
    }
    grabadorRef.current = null;
    setGrabandoVoz(false);
  };

  const alternarGrabacionVoz = () => {
    if (grabandoVoz) detenerGrabacionVoz();
    else void iniciarGrabacionVoz();
  };

  const oirGrabacionVoz = () => {
    if (oyendoVoz) {
      detenerReproduccionRef.current?.();
      detenerReproduccionRef.current = null;
      setOyendoVoz(false);
      return;
    }
    const nombre = glosa.trim() || fraseVoz.trim() || "Comando de voz";
    setOyendoVoz(true);
    detenerReproduccionRef.current = reproducirComandoVoz(
      { id: "preview", nombre, frase: fraseVoz.trim() || nombre, audioDataUrl, creado: "" },
      () => {
        detenerReproduccionRef.current = null;
        setOyendoVoz(false);
      },
    );
  };

  const rehacerVoz = () => {
    limpiarRecursosVoz();
    setAudioDataUrl(null);
    setFraseVoz("");
    setErrorVoz(null);
    setErrorGuardar(null);
  };

  const glosaLimpia = normalizarGlosa(glosa);
  const puedeGuardarVoz = esVoz && glosa.trim().length > 0 && (audioDataUrl !== null || fraseVoz.trim().length > 0) && !grabandoVoz && !guardando;
  const puedeGuardar = esVoz ? puedeGuardarVoz : completas && glosa.trim().length > 0 && !guardando;

  const guardar = async () => {
    if (!puedeGuardar) return;
    setErrorGuardar(null);
    if (esVoz) {
      try {
        const creado = guardarComandoVoz({
          nombre: glosa.trim(),
          frase: fraseVoz.trim() || glosa.trim(),
          audioDataUrl,
        });
        avisar(`Comando de voz «${creado.nombre}» guardado. Ahora puedes darle una acción en Atajos.`);
        navegar("/atajos");
      } catch (e) {
        setErrorGuardar({ mensaje: e instanceof Error ? e.message : "No se pudo guardar el comando de voz.", conexion: false });
      }
      return;
    }
    if (esGesto) {
      const nombre = glosa.trim().slice(0, 40);
      setGuardando(true);
      try {
        await crearGesto({ nombre, grabaciones: muestras }, usuarioActual());
        avisar(`Gesto «${nombre}» guardado. Ahora puedes darle una acción en Atajos.`);
        navegar("/atajos");
      } catch (e) {
        setErrorGuardar({ mensaje: mensajePlayground(e, "No se pudo guardar el gesto."), conexion: esFalloDeConexion(e) });
      } finally {
        setGuardando(false);
      }
      return;
    }
    if (!glosaValida(glosaLimpia)) {
      setErrorGuardar({ mensaje: MENSAJE_GLOSA, conexion: false });
      return;
    }
    setGuardando(true);
    try {
      const r = await crearSena({ glosa: glosaLimpia, dominio: dominioDeCategoria(categoria), grabaciones: muestras }, usuarioActual());
      if (r.advertencias.length > 0) {
        setCreada(r);
      } else {
        avisar(`Seña «${r.glosa}» guardada. Ya se puede reconocer.`);
        navegar("/biblioteca");
      }
    } catch (e) {
      setErrorGuardar({ mensaje: mensajeDeError(e, "No se pudo guardar la seña."), conexion: esFalloDeConexion(e) });
    } finally {
      setGuardando(false);
    }
  };

  const estadoCamara = (() => {
    if (captura.error) return captura.error;
    if (captura.cargando) return "Cargando el modelo de manos…";
    if (!captura.listo) return "Activa la cámara para grabar.";
    if (grabando) return captura.manosDetectadas === 0 ? "No veo tus manos. Ponlas frente a la cámara." : "Grabando. Pulsa otra vez al terminar la seña.";
    if (completas) return "Ya tienes las 5 muestras.";
    return "Pulsa el botón, haz la seña y vuelve a pulsarlo al terminar.";
  })();

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo={esVoz ? "Nuevo comando de voz" : `Paso 2 de 3 · ${completas ? "Revisar" : "Grabar"}`}
        titulo={esVoz ? "Registrar comando de voz" : "Registrar seña"}
      />

      <div className={estilos.cuerpo}>
        <div className={estilos.columnaGrabacion}>
          {esVoz ? (
            <>
              <div className={estilos.panelVoz}>
                <p className={estilos.etiquetaVoz}>
                  <span className={[estilos.puntoVoz, grabandoVoz ? estilos.puntoVozActivo : ""].join(" ")} aria-hidden="true" />
                  {grabandoVoz ? "Grabando micrófono…" : audioDataUrl ? "Audio grabado · listo" : "Micrófono listo"}
                </p>

                <div className={[estilos.circuloVoz, grabandoVoz ? estilos.circuloVozGrabando : ""].join(" ")}>
                  <Icon nombre="volumen" tamano={42} />
                </div>

                <p className={estilos.fraseDetectada}>
                  {fraseVoz.trim() ? `«${fraseVoz.trim()}»` : grabandoVoz ? "Habla claro tu comando ahora…" : "Pulsa el botón para grabar tu comando de voz"}
                </p>
                <p className={estilos.cuentaTexto}>
                  {audioDataUrl
                    ? "Puedes oír tu grabación o editar la frase a la derecha."
                    : "Se guardará tu audio para oírlo después y la frase que activa la acción."}
                </p>
              </div>

              <div className={estilos.control}>
                <motion.button
                  type="button"
                  className={estilos.grabar}
                  onClick={alternarGrabacionVoz}
                  aria-pressed={grabandoVoz}
                  aria-label={grabandoVoz ? "Detener grabación de voz" : "Grabar comando de voz"}
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.92 }}
                >
                  {grabandoVoz ? (
                    <motion.span
                      className={estilos.grabarAnillo}
                      animate={{ scale: [1, 1.35], opacity: [0.7, 0] }}
                      transition={{ duration: 1, repeat: Infinity, ease: "easeOut" }}
                    />
                  ) : null}
                  {grabandoVoz ? <span className={estilos.detenerVoz} /> : <Icon nombre="volumen" tamano={28} />}
                </motion.button>

                <div className={estilos.progreso}>
                  <p className={estilos.leyenda}>
                    {grabandoVoz
                      ? "Grabando… pulsa otra vez cuando termines de decir tu comando."
                      : audioDataUrl
                        ? "Grabación lista. Puedes probar cómo suena con «Oír comando»."
                        : "Pulsa el botón verde, di el comando (ej.: «modo trabajo») y detén."}
                  </p>
                  <div className={estilos.accionesVoz}>
                    {audioDataUrl || fraseVoz.trim() ? (
                      <Boton variante="contorno" compacto icono="volumen" onClick={oirGrabacionVoz}>
                        {oyendoVoz ? "Detener audio" : "Oír comando"}
                      </Boton>
                    ) : null}
                    {audioDataUrl || fraseVoz.trim() ? (
                      <button type="button" className={estilos.rehacer} onClick={rehacerVoz} disabled={grabandoVoz}>
                        Regrabar voz
                      </button>
                    ) : null}
                  </div>
                  {errorVoz ? (
                    <p className={estilos.error} role="alert">
                      {errorVoz}
                    </p>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            <>
              <CameraView
                variante="registrar"
                rotuloExtra={grabando ? "grabando" : undefined}
                videoRef={captura.videoRef}
                cuadroRef={captura.cuadroRef}
                manosDetectadas={captura.manosDetectadas}
                cargandoModelo={captura.cargando}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {completas ? (
                    <motion.span
                      key="listo"
                      className={estilos.cuenta}
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      <Icon nombre="check" tamano={96} />
                    </motion.span>
                  ) : (
                    <motion.span
                      key={muestraActual}
                      className={estilos.cuenta}
                      initial={{ scale: 0.6, opacity: 0, y: 14 }}
                      animate={{ scale: 1, opacity: 1, y: 0 }}
                      exit={{ scale: 1.2, opacity: 0 }}
                      transition={{ type: "spring", stiffness: 400, damping: 26 }}
                    >
                      {muestraActual}
                    </motion.span>
                  )}
                </AnimatePresence>
                <p className={estilos.cuentaTexto}>
                  {completas ? "Listo: 5 de 5 muestras" : `Muestra ${muestraActual} de ${MUESTRAS_TOTALES}`}
                </p>
              </CameraView>

              <div className={estilos.control}>
                <motion.button
                  type="button"
                  className={estilos.grabar}
                  onClick={alternarGrabacion}
                  disabled={completas || (!grabando && !captura.listo)}
                  aria-pressed={grabando}
                  aria-label={grabando ? "Terminar la muestra" : "Grabar muestra"}
                  whileHover={completas ? undefined : { scale: 1.06 }}
                  whileTap={completas ? undefined : { scale: 0.92 }}
                >
                  {grabando ? (
                    <motion.span
                      className={estilos.grabarAnillo}
                      animate={{ scale: [1, 1.35], opacity: [0.7, 0] }}
                      transition={{ duration: 1, repeat: Infinity, ease: "easeOut" }}
                    />
                  ) : null}
                  <motion.span className={estilos.grabarIcono} animate={{ scale: grabando ? [1, 0.7, 1] : 1 }} transition={{ duration: 0.8, repeat: grabando ? Infinity : 0 }} />
                </motion.button>

                <div className={estilos.progreso}>
                  <div className={estilos.segmentos} role="progressbar" aria-valuemin={0} aria-valuemax={MUESTRAS_TOTALES} aria-valuenow={grabadas} aria-label="Muestras grabadas">
                    {Array.from({ length: MUESTRAS_TOTALES }, (_, i) => {
                      const hecha = i < grabadas;
                      const actual = i === grabadas && !completas;
                      return (
                        <motion.span
                          key={i}
                          className={estilos.segmento}
                          initial={false}
                          animate={{
                            backgroundColor: hecha ? "#d4ff3a" : actual ? "#71717a" : "#26262c",
                            opacity: actual && grabando ? [1, 0.4, 1] : 1,
                          }}
                          transition={{ duration: actual && grabando ? 0.8 : 0.3, repeat: actual && grabando ? Infinity : 0 }}
                        />
                      );
                    })}
                  </div>
                  <p className={estilos.leyenda}>
                    {grabadas} de {MUESTRAS_TOTALES} muestras grabadas
                  </p>
                  <p className={captura.error ? estilos.error : estilos.leyenda} role={captura.error ? "alert" : "status"}>
                    {estadoCamara}
                  </p>
                  {avisoMuestra ? (
                    <p className={estilos.error} role="alert">
                      {avisoMuestra}
                    </p>
                  ) : null}
                  {grabadas > 0 ? (
                    <button type="button" className={estilos.rehacer} onClick={rehacer} disabled={grabando}>
                      Rehacer las muestras
                    </button>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </div>

        <div className={estilos.formulario}>
          <Segmentado
            etiquetaGrupo="Para qué se usa"
            valor={uso}
            onChange={(nuevo) => {
              if (uso === "voz" && nuevo !== "voz") limpiarRecursosVoz();
              setErrorGuardar(null);
              setUso(nuevo);
            }}
            opciones={[
              { id: "palabra", etiqueta: "Palabra" },
              { id: "gesto", etiqueta: "Gesto" },
              { id: "voz", etiqueta: "Voz" },
            ]}
          />
          <CampoLinea
            etiqueta={esVoz ? "Nombre del comando" : esGesto ? "Nombre del gesto" : "Glosa"}
            valor={glosa}
            onChange={setGlosa}
            variante="glosa"
            placeholder={esVoz ? "Ej.: MODO TRABAJO" : esGesto ? "Ej.: PALMA ARRIBA" : "Ej.: MEDICINA"}
          />
          {esVoz ? (
            <>
              <CampoLinea
                etiqueta="Frase hablada que lo activa"
                caja
                valor={fraseVoz}
                onChange={setFraseVoz}
                placeholder="Ej.: abrir modo trabajo"
              />
              <p className={estilos.nota}>
                Luego podrás asignarle aplicaciones, páginas, atajos de teclado, comandos o flujos desde Atajos y Flujos, igual que con un gesto.
              </p>
            </>
          ) : esGesto ? (
            <p className={estilos.nota}>La acción se asigna después, en Atajos.</p>
          ) : (
            <Selector etiqueta="Categoría" opciones={CATEGORIAS} valor={categoria} onChange={setCategoria} />
          )}
          {!esVoz ? (
            <p className={estilos.nota}>
              {esGesto
                ? "Un gesto de atajo es solo tuyo y no forma parte de la LSC. Se guarda en tu cuenta y solo tú lo ves."
                : "Se guarda solo como puntos clave, nunca video. Desde que la guardas, la app ya puede reconocerla."}
            </p>
          ) : null}
          {errorGuardar ? (
            <div className={estilos.errorCaja} role="alert">
              <span>{errorGuardar.mensaje}</span>
              {errorGuardar.conexion ? (
                <Boton variante="acento" compacto icono="regrabar" onClick={() => void guardar()}>
                  Reintentar
                </Boton>
              ) : null}
            </div>
          ) : null}
          {creada ? (
            <div className={estilos.avisosCaja} role="status">
              <p className={estilos.avisosTitulo}>Seña «{creada.glosa}» guardada. Queda pendiente de validación.</p>
              <ul className={estilos.avisosLista}>
                {creada.advertencias.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
              <Boton variante="claro" compacto onClick={() => navegar("/biblioteca")}>
                Ir a la Biblioteca
              </Boton>
            </div>
          ) : null}
          <div className={estilos.acciones}>
            <Boton
              variante="claro"
              disabled={!puedeGuardar || creada !== null}
              onClick={() => void guardar()}
              title={
                puedeGuardar
                  ? undefined
                  : esVoz
                    ? "Graba tu voz o escribe la frase y el nombre del comando"
                    : "Graba las 5 muestras y escribe la glosa para guardar"
              }
            >
              {guardando ? "Guardando…" : esVoz ? "Guardar comando de voz" : esGesto ? "Guardar gesto" : "Guardar seña"}
            </Boton>
            <Boton variante="fantasma" onClick={() => navegar(esVoz || esGesto ? "/atajos" : "/biblioteca")}>
              Cancelar
            </Boton>
          </div>
        </div>
      </div>
    </div>
  );
}
