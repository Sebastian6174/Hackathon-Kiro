// Tarea 6 · spec frontend-app · pantalla "1 · Traducir": cámara, glosas reconocidas y frase en español.
// No hay datos inventados: hasta que el reconocimiento esté conectado (tareas 13 a 15), la frase se puede escribir con «Corregir».
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { CameraView } from "../components/camara/CameraView";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { detenerVoz, hablar } from "../speech/speak";
import { useAppState } from "../state/AppState";
import estilos from "./Traducir.module.css";

const VOCES = ["Natural · es-CO", "Clara · es-MX", "Suave · es-ES"] as const;
const FINES_DE_SENA = ["pausa", "botón"] as const;

export function Traducir() {
  const { historial, agregarHistorial, avisar } = useAppState();
  const [capturando, setCapturando] = useState(false);
  const [voz, setVoz] = useState(0);
  const [finDeSena, setFinDeSena] = useState(0);
  const [frase, setFrase] = useState("");
  const [editando, setEditando] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editando) campo.current?.focus();
  }, [editando]);

  useEffect(() => detenerVoz, []);

  const leerEnVozAlta = () => {
    if (!frase.trim()) return;
    setLeyendo(true);
    hablar(frase, () => setLeyendo(false));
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

  const terminarEdicion = () => {
    setEditando(false);
    const limpia = frase.trim();
    if (limpia) agregarHistorial(limpia);
  };

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="LSC → Español"
        titulo="Traducir"
        acciones={
          <div className={estilos.ajustesRapidos}>
            <button type="button" className={estilos.ajuste} onClick={() => setVoz((v) => (v + 1) % VOCES.length)} aria-label={`Voz de salida: ${VOCES[voz]}. Cambiar`}>
              <span className={estilos.ajusteNombre}>Voz de salida:</span>
              <span className={estilos.ajusteValor}>{VOCES[voz]}</span>
            </button>
            <button type="button" className={estilos.ajuste} onClick={() => setFinDeSena((v) => (v + 1) % FINES_DE_SENA.length)} aria-label={`Fin de seña: ${FINES_DE_SENA[finDeSena]}. Cambiar`}>
              <span className={estilos.ajusteNombre}>Fin de seña:</span>
              <span className={estilos.ajusteValor}>{FINES_DE_SENA[finDeSena]}</span>
            </button>
          </div>
        }
      />

      <div className={estilos.cuerpo}>
        <div className={estilos.columnaCamara}>
          <CameraView variante="traducir" rotuloExtra={capturando ? "capturando" : "en pausa"} />

          <div className={estilos.captura}>
            <motion.button
              type="button"
              className={estilos.grabar}
              onClick={() => setCapturando((v) => !v)}
              aria-pressed={capturando}
              aria-label={capturando ? "Detener la captura" : "Empezar a capturar señas"}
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
              <p className={estilos.glosasVacio} aria-live="polite">
                {capturando
                  ? "Haz una seña frente a la cámara."
                  : "Pulsa el botón para empezar a capturar."}
              </p>
            </div>
          </div>
        </div>

        <div className={estilos.columnaTraduccion}>
          <div className={estilos.traduccion}>
            <p className="rotulo">Traducción</p>
            {editando ? (
              <textarea
                ref={campo}
                className={[estilos.frase, estilos.fraseEditable].join(" ")}
                rows={3}
                value={frase}
                placeholder="Escribe la frase…"
                aria-label="Escribir o corregir la frase"
                onChange={(e) => setFrase(e.target.value)}
                onBlur={terminarEdicion}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    terminarEdicion();
                  }
                  if (e.key === "Escape") setEditando(false);
                }}
              />
            ) : frase ? (
              <motion.p className={estilos.frase} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                {frase}
              </motion.p>
            ) : (
              <p className={estilos.fraseVacia}>Aquí aparecerá la traducción de tus señas.</p>
            )}
            <div className={estilos.acciones}>
              <Boton variante="claro" compacto icono={leyendo ? "volumen" : undefined} disabled={!frase.trim()} onClick={leerEnVozAlta}>
                {leyendo ? "Leyendo…" : "Leer en voz alta"}
              </Boton>
              <Boton variante="fantasma" compacto disabled={!frase.trim()} onClick={copiar}>
                {copiado ? "¡Copiado!" : "Copiar"}
              </Boton>
              <Boton variante="fantasma" compacto onClick={() => (editando ? terminarEdicion() : setEditando(true))}>
                {editando ? "Listo" : frase ? "Corregir" : "Escribir"}
              </Boton>
            </div>
            <p className={estilos.nota}>El reconocimiento automático de señas todavía no está conectado. Mientras tanto puedes escribir la frase.</p>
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
