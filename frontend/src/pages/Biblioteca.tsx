// Tareas 8 y 15 · spec frontend-app · pantalla "3 · Biblioteca": señas reales del backend y gestos de atajo locales,
// con pestañas y búsqueda. Sin datos de ejemplo: si el backend no responde se muestra el error con «Reintentar».
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { listarSenas, validarSena } from "../api/client";
import type { Sena } from "../api/types";
import { usuarioActual } from "../api/usuario";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { EstadoVacio } from "../components/ui/EstadoVacio";
import { Pestanas } from "../components/ui/Pestanas";
import { CATEGORIAS } from "../data/mock";
import { filtrarMosaicos, PESTANAS, resumenBiblioteca, textoResumen } from "../lib/biblioteca";
import { combinarMosaicos, esFalloDeConexion, mensajeDeError } from "../lib/senas";
import { useAppState } from "../state/AppState";
import type { PestanaBiblioteca } from "../types";
import estilos from "./Biblioteca.module.css";

type Carga = { estado: "cargando" } | { estado: "listo"; senas: Sena[] } | { estado: "error"; mensaje: string; conexion: boolean };

export function Biblioteca() {
  const navegar = useNavigate();
  const { mosaicos: locales, avisar } = useAppState();
  const [carga, setCarga] = useState<Carga>({ estado: "cargando" });
  const [pestana, setPestana] = useState<PestanaBiblioteca>("todas");
  const [consulta, setConsulta] = useState("");
  const [seleccionado, setSeleccionado] = useState<string | null>(null);
  const [validando, setValidando] = useState<string | null>(null);
  const [errorValidar, setErrorValidar] = useState<string | null>(null);

  const cargar = useCallback(async (): Promise<void> => {
    setCarga({ estado: "cargando" });
    try {
      const senas = await listarSenas();
      setCarga({ estado: "listo", senas });
    } catch (e) {
      setCarga({ estado: "error", mensaje: mensajeDeError(e, "No se pudo cargar la biblioteca."), conexion: esFalloDeConexion(e) });
    }
  }, []);

  useEffect(() => {
    let vigente = true;
    listarSenas().then(
      (senas) => {
        if (vigente) setCarga({ estado: "listo", senas });
      },
      (e: unknown) => {
        if (vigente) setCarga({ estado: "error", mensaje: mensajeDeError(e, "No se pudo cargar la biblioteca."), conexion: esFalloDeConexion(e) });
      },
    );
    return () => {
      vigente = false;
    };
  }, []);

  const senas = carga.estado === "listo" ? carga.senas : null;
  const mosaicos = useMemo(() => combinarMosaicos(senas ?? [], locales, CATEGORIAS), [senas, locales]);
  const visibles = useMemo(() => filtrarMosaicos(mosaicos, pestana, consulta), [mosaicos, pestana, consulta]);
  const resumen = useMemo(() => resumenBiblioteca(mosaicos, { validadas: 0, pendientes: 0 }), [mosaicos]);

  const validar = async (id: string, glosa: string) => {
    setValidando(id);
    setErrorValidar(null);
    try {
      const actualizada = await validarSena(id, usuarioActual());
      setCarga((previa) =>
        previa.estado === "listo" ? { estado: "listo", senas: previa.senas.map((s) => (s.id === id ? actualizada : s)) } : previa,
      );
      avisar(actualizada.estado === "validada" ? `«${glosa}» quedó validada` : `Validación de «${glosa}» registrada`);
    } catch (e) {
      setErrorValidar(mensajeDeError(e, "No se pudo validar la seña."));
    } finally {
      setValidando(null);
    }
  };

  const botonNueva = (
    <Boton variante="acento" onClick={() => navegar("/registrar")}>
      + Nueva seña
    </Boton>
  );

  const rotulo =
    carga.estado === "listo" ? textoResumen(resumen) : carga.estado === "cargando" ? "Cargando señas…" : "No se pudo cargar";

  return (
    <div className={estilos.pagina}>
      <PageHeader rotulo={rotulo} titulo="Biblioteca" acciones={botonNueva} />

      {carga.estado === "cargando" ? (
        <EstadoVacio icono="biblioteca" titulo="Cargando la biblioteca…" texto="Pidiendo las señas al servidor." />
      ) : carga.estado === "error" ? (
        <EstadoVacio
          icono="biblioteca"
          tono="error"
          titulo={carga.conexion ? "No pudimos conectar con el servidor" : "No se pudo cargar la biblioteca"}
          texto={carga.mensaje}
        >
          <Boton variante="acento" icono="regrabar" onClick={() => void cargar()}>
            Reintentar
          </Boton>
        </EstadoVacio>
      ) : mosaicos.length === 0 ? (
        <EstadoVacio icono="mano" titulo="Aún no hay señas ni gestos" texto="Graba la primera seña con 5 muestras. Queda pendiente hasta que otra persona la valide.">
          {botonNueva}
        </EstadoVacio>
      ) : (
        <>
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

          {errorValidar ? (
            <p className={estilos.errorValidar} role="alert">
              {errorValidar}
            </p>
          ) : null}

          {visibles.length === 0 ? (
            <EstadoVacio
              icono="buscar"
              titulo="No hay resultados"
              texto={consulta ? "Ninguna seña coincide con tu búsqueda en este filtro." : "No hay nada en este filtro todavía."}
            />
          ) : (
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
                          disabled={validando !== null}
                          initial={{ opacity: 0.0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          whileHover={{ scale: 1.06 }}
                          whileTap={{ scale: 0.94 }}
                          onClick={() => void validar(m.id, m.glosa)}
                          aria-label={`Validar la seña ${m.glosa}`}
                        >
                          <Icon nombre="check" tamano={14} />
                          {validando === m.id ? "Validando…" : "Validar"}
                        </motion.button>
                      ) : null}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </motion.div>
          )}
        </>
      )}
    </div>
  );
}
