// Tareas 7 y 15 · spec frontend-app · pantalla "2 · Registrar seña": 5 muestras reales de la cámara (solo puntos clave)
// y guardado con POST /senas. El gesto de atajo todavía no tiene backend y se guarda solo en este equipo.
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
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
import { mensajePlayground } from "../lib/playground";
import { dominioDeCategoria, esFalloDeConexion, glosaValida, mensajeDeError, normalizarGlosa } from "../lib/senas";
import { useAppState } from "../state/AppState";
import estilos from "./RegistrarSena.module.css";

const MUESTRAS_TOTALES = 5;
const MENSAJE_CORTA = "Esa muestra fue muy corta o no se vieron tus manos, y no se contó. Grábala otra vez.";
const MENSAJE_GLOSA = "La glosa solo puede tener letras, números, guion y guion bajo (hasta 40 caracteres).";

type Uso = "palabra" | "gesto";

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

  const glosaLimpia = normalizarGlosa(glosa);
  const puedeGuardar = completas && glosa.trim().length > 0 && !guardando;

  const guardar = async () => {
    if (!puedeGuardar) return;
    setErrorGuardar(null);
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
      <PageHeader rotulo={`Paso 2 de 3 · ${completas ? "Revisar" : "Grabar"}`} titulo="Registrar seña" />

      <div className={estilos.cuerpo}>
        <div className={estilos.columnaGrabacion}>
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
        </div>

        <div className={estilos.formulario}>
          <Segmentado
            etiquetaGrupo="Para qué se usa"
            valor={uso}
            onChange={setUso}
            opciones={[
              { id: "palabra", etiqueta: "Palabra" },
              { id: "gesto", etiqueta: "Gesto de atajo" },
            ]}
          />
          <CampoLinea
            etiqueta={esGesto ? "Nombre del gesto" : "Glosa"}
            valor={glosa}
            onChange={setGlosa}
            variante="glosa"
            placeholder={esGesto ? "Ej.: PALMA ARRIBA" : "Ej.: MEDICINA"}
          />
          {esGesto ? (
            <p className={estilos.nota}>La acción se asigna después, en Atajos.</p>
          ) : (
            <Selector etiqueta="Categoría" opciones={CATEGORIAS} valor={categoria} onChange={setCategoria} />
          )}
          <p className={estilos.nota}>
            {esGesto
              ? "Un gesto de atajo es solo tuyo y no forma parte de la LSC. Se guarda en tu cuenta y solo tú lo ves."
              : "Se guarda solo como puntos clave, nunca video. Desde que la guardas, la app ya puede reconocerla."}
          </p>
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
              title={puedeGuardar ? undefined : "Graba las 5 muestras y escribe la glosa para guardar"}
            >
              {guardando ? "Guardando…" : esGesto ? "Guardar gesto" : "Guardar seña"}
            </Boton>
            <Boton variante="fantasma" onClick={() => navegar("/biblioteca")}>
              Cancelar
            </Boton>
          </div>
        </div>
      </div>
    </div>
  );
}


