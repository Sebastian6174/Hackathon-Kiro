// Tarea 7 · spec frontend-app · pantalla "2 · Registrar seña": 5 muestras con la cámara y datos de la seña.
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CameraView } from "../components/camara/CameraView";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { CampoLinea } from "../components/ui/CampoLinea";
import { Segmentado } from "../components/ui/Segmentado";
import { Selector } from "../components/ui/Selector";
import { CATEGORIAS } from "../data/mock";
import { useAppState } from "../state/AppState";
import estilos from "./RegistrarSena.module.css";

const MUESTRAS_TOTALES = 5;
const DURACION_MUESTRA_MS = 1600;

type Uso = "palabra" | "gesto";

export function RegistrarSena() {
  const navegar = useNavigate();
  const { agregarSena, agregarAtajo, avisar } = useAppState();
  const [uso, setUso] = useState<Uso>("palabra");
  const [glosa, setGlosa] = useState("");
  const [significa, setSignifica] = useState("");
  const [categoria, setCategoria] = useState<string>(CATEGORIAS[0]);
  const [grabadas, setGrabadas] = useState(0);
  const [grabando, setGrabando] = useState(false);
  const temporizador = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (temporizador.current !== null) window.clearTimeout(temporizador.current);
    },
    [],
  );

  const completas = grabadas >= MUESTRAS_TOTALES;
  const muestraActual = Math.min(grabadas + 1, MUESTRAS_TOTALES);
  const esGesto = uso === "gesto";

  const grabarMuestra = () => {
    if (grabando || completas) return;
    setGrabando(true);
    temporizador.current = window.setTimeout(() => {
      setGrabando(false);
      setGrabadas((n) => Math.min(n + 1, MUESTRAS_TOTALES));
    }, DURACION_MUESTRA_MS);
  };

  const puedeGuardar = completas && glosa.trim().length > 0;

  const guardar = () => {
    if (!puedeGuardar) return;
    if (esGesto) {
      agregarAtajo(glosa.trim(), significa.trim() || "Sin acción asignada");
      avisar(`Gesto «${glosa.trim()}» guardado`);
      navegar("/atajos");
      return;
    }
    agregarSena(glosa, significa);
    avisar(`Seña «${glosa.trim().toUpperCase()}» guardada. Queda pendiente de validación.`);
    navegar("/biblioteca");
  };

  return (
    <div className={estilos.pagina}>
      <PageHeader rotulo={`Paso 2 de 3 · ${completas ? "Revisar" : "Grabar"}`} titulo="Registrar seña" />

      <div className={estilos.cuerpo}>
        <div className={estilos.columnaGrabacion}>
          <CameraView variante="registrar" rotuloExtra={grabando ? "grabando" : undefined}>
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
              onClick={grabarMuestra}
              disabled={completas}
              aria-label={grabando ? "Grabando muestra" : "Grabar muestra"}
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
          <CampoLinea
            etiqueta={esGesto ? "Qué hace" : "Significa"}
            valor={significa}
            onChange={setSignifica}
            placeholder={esGesto ? "Ej.: abrir Google Chrome" : "Ej.: medicina, medicamento"}
          />
          <Selector etiqueta="Categoría" opciones={CATEGORIAS} valor={categoria} onChange={setCategoria} />
          <p className={estilos.nota}>
            {esGesto
              ? "Un gesto de atajo es solo tuyo y no forma parte de la LSC. Se guarda como puntos clave, nunca video."
              : "Se guarda solo como puntos clave, nunca video. Queda pendiente hasta que otra persona sorda la valide."}
          </p>
          <div className={estilos.acciones}>
            <Boton
              variante="claro"
              disabled={!puedeGuardar}
              onClick={guardar}
              title={puedeGuardar ? undefined : "Graba las 5 muestras y escribe la glosa para guardar"}
            >
              {esGesto ? "Guardar gesto" : "Guardar seña"}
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


