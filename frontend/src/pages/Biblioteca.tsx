// Tarea 8 · spec frontend-app · pantalla "3 · Biblioteca": cuadrícula de señas y gestos con pestañas y búsqueda.
import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { Pestanas } from "../components/ui/Pestanas";
import { DATOS_DEMO } from "../data/config";
import { SENAS_OCULTAS } from "../data/mock";
import { filtrarMosaicos, PESTANAS, resumenBiblioteca, textoResumen } from "../lib/biblioteca";
import { useAppState } from "../state/AppState";
import type { PestanaBiblioteca } from "../types";
import estilos from "./Biblioteca.module.css";

export function Biblioteca() {
  const navegar = useNavigate();
  const { mosaicos, validarSena, avisar } = useAppState();
  const [pestana, setPestana] = useState<PestanaBiblioteca>("todas");
  const [consulta, setConsulta] = useState("");
  const [seleccionado, setSeleccionado] = useState<string | null>(null);

  const visibles = useMemo(() => filtrarMosaicos(mosaicos, pestana, consulta), [mosaicos, pestana, consulta]);
  const resumen = useMemo(() => resumenBiblioteca(mosaicos, DATOS_DEMO ? SENAS_OCULTAS : { validadas: 0, pendientes: 0 }), [mosaicos]);

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo={textoResumen(resumen)}
        titulo="Biblioteca"
        acciones={
          <Boton variante="acento" onClick={() => navegar("/registrar")}>
            + Nueva seña
          </Boton>
        }
      />

      <div className={estilos.filtros}>
        <Pestanas pestanas={PESTANAS} activa={pestana} onChange={setPestana} etiquetaGrupo="Filtrar la biblioteca" />
        <label className={estilos.buscar}>
          <Icon nombre="buscar" tamano={18} />
          <input
            className={estilos.buscarEntrada}
            type="search"
            value={consulta}
            placeholder="Buscar glosa o significado"
            aria-label="Buscar glosa o significado"
            onChange={(e) => setConsulta(e.target.value)}
          />
        </label>
      </div>

      <motion.div className={estilos.cuadricula} layout>
        <AnimatePresence mode="popLayout" initial>
          {visibles.map((m, i) => {
            const activo = m.id === seleccionado;
            const pendiente = m.tipo === "sena" && m.estado === "pendiente";
            const clases = [estilos.mosaico, pendiente ? estilos.mosaicoPendiente : "", activo ? estilos.mosaicoActivo : ""].join(" ");
            return (
              <motion.div
                key={m.id}
                layout
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={{ type: "spring", stiffness: 420, damping: 34, delay: Math.min(i, 8) * 0.03 }}
                style={{ position: "relative" }}
              >
                <motion.button
                  type="button"
                  className={clases}
                  style={{ width: "100%" }}
                  aria-pressed={activo}
                  onClick={() => setSeleccionado(m.id)}
                  whileHover={{ y: -4 }}
                  whileTap={{ scale: 0.98 }}
                >
                  <Icon nombre={m.tipo === "atajo" ? "rayo" : "mano"} tamano={40} />
                  <span className={estilos.mosaicoTexto}>
                    <span className={estilos.glosa}>{m.glosa}</span>
                    <span className={estilos.subtitulo}>{m.subtitulo}</span>
                  </span>
                </motion.button>
                {pendiente ? (
                  <motion.button
                    type="button"
                    className={estilos.validar}
                    initial={{ opacity: 0.0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    whileHover={{ scale: 1.06 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={() => {
                      validarSena(m.id);
                      avisar(`«${m.glosa}» validada`);
                    }}
                    aria-label={`Validar la seña ${m.glosa}`}
                  >
                    <Icon nombre="check" tamano={14} />
                    Validar
                  </motion.button>
                ) : null}
              </motion.div>
            );
          })}
        </AnimatePresence>
        {visibles.length === 0 ? (
          <p className={estilos.vacio}>
            {mosaicos.length === 0
              ? "Aún no hay señas ni gestos. Graba el primero con «+ Nueva seña»."
              : "No hay resultados para tu búsqueda o filtro."}
          </p>
        ) : null}
      </motion.div>
    </div>
  );
}

