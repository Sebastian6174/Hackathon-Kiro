// Tarea 9 · spec frontend-app · pantallas "6a/6b · Nuevo atajo": configurar la acción de un gesto con vista previa.
import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { CampoLinea } from "../components/ui/CampoLinea";
import { Interruptor } from "../components/ui/Interruptor";
import { Selector } from "../components/ui/Selector";
import {
  APLICACIONES_DETECTADAS,
  NAVEGADORES_DETECTADOS,
  OPCIONES_SI_ABIERTA,
  TIPOS_ACCION,
} from "../data/mock";
import { resumenAplicacion, resumenNavegador, resumenSimple } from "../lib/atajo";
import { normalizar } from "../lib/texto";
import { useAppState } from "../state/AppState";
import type { TipoAccion } from "../types";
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
  const { agregarAtajo, avisar } = useAppState();

  const tipo: TipoAccion = esTipoAccion(tipoUrl) ? tipoUrl : "aplicacion";
  const gesto = (ubicacion.state as { gesto?: string } | null)?.gesto ?? "";

  const [appId, setAppId] = useState("vscode");
  const [consultaApp, setConsultaApp] = useState<string | null>(null);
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
  const [pedirConfirmacion, setPedirConfirmacion] = useState(false);
  const [sostener, setSostener] = useState(true);

  const app = APLICACIONES_DETECTADAS.find((a) => a.id === appId) ?? APLICACIONES_DETECTADAS[0]!;
  const navegador = NAVEGADORES_DETECTADOS.find((n) => n.id === navegadorId) ?? NAVEGADORES_DETECTADOS[0]!;

  const appsVisibles = useMemo(() => {
    if (!consultaApp) return APLICACIONES_DETECTADAS;
    const buscado = normalizar(consultaApp);
    return APLICACIONES_DETECTADAS.filter((a) => normalizar(a.nombre).includes(buscado));
  }, [consultaApp]);

  const resumen = useMemo(() => {
    if (tipo === "aplicacion") {
      return resumenAplicacion({ gesto: gesto || "tu gesto", aplicacion: app.nombreCompleto ?? app.nombre, argumentos, siAbierta });
    }
    if (tipo === "navegador") {
      return resumenNavegador({ gesto: gesto || "tu gesto", navegador: navegador.nombre, perfil: PERFILES[perfil] ?? "", urls });
    }
    const config = CONFIG_SIMPLE[tipo];
    return resumenSimple({ gesto: gesto || "tu gesto", accion: config.titulo, valor: valorSimple[tipo] ?? "" });
  }, [tipo, gesto, app, argumentos, siAbierta, navegador, perfil, urls, valorSimple]);

  const cambiarTipo = (nuevo: TipoAccion) => {
    navegar(`/atajos/nuevo/${nuevo}`, { replace: true, state: { gesto } });
  };

  const guardar = () => {
    agregarAtajo(gesto || "Atajo nuevo", resumen.pasos[0] ?? "Sin acción");
    avisar(`Atajo «${gesto || "nuevo"}» guardado`);
    navegar("/atajos");
  };

  const cambiarUrl = (i: number, valor: string) => setUrls((previas) => previas.map((u, j) => (j === i ? valor : u)));

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="Nuevo atajo · acción simple"
        titulo="Configurar atajo"
        acciones={
          <>
            <Boton variante="fantasma" onClick={() => navegar("/atajos")}>
              Cancelar
            </Boton>
            <Boton variante="claro" onClick={guardar}>
              Guardar atajo
            </Boton>
          </>
        }
      />

      <div className={estilos.cuerpo}>
        <div className={estilos.configuracion}>
          <section className={estilos.gesto} aria-label="Gesto del atajo">
            <span className={estilos.gestoVista}>
              <Icon nombre="mano" tamano={28} />
            </span>
            <span className={estilos.gestoTextos}>
              <span className="rotulo">1 · Gesto</span>
              <span className={estilos.gestoNombre}>{gesto || "Sin gesto"}</span>
              <span className={estilos.gestoDetalle}>{gesto ? "Gesto seleccionado" : "Aún no has grabado un gesto"}</span>
            </span>
            <Boton variante="contorno" icono="regrabar" onClick={() => navegar("/registrar")}>
              Regrabar
            </Boton>
          </section>

          <div className={estilos.divisor} />

          <section className={estilos.paso}>
            <p className="rotulo">2 · ¿Qué hace el gesto?</p>
            <div className={estilos.tipos} role="radiogroup" aria-label="Tipo de acción">
              {TIPOS_ACCION.map((t) => {
                const activo = t.id === tipo;
                return (
                  <motion.button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={activo}
                    className={[estilos.tipo, activo ? estilos.tipoActivo : ""].join(" ")}
                    onClick={() => cambiarTipo(t.id)}
                    whileTap={{ scale: 0.96 }}
                  >
                    {activo ? (
                      <motion.span layoutId="tipo-activo" className={estilos.tipoFondo} transition={{ type: "spring", stiffness: 500, damping: 36 }} />
                    ) : null}
                    <span className={estilos.tipoTexto}>{t.nombre}</span>
                  </motion.button>
                );
              })}
            </div>
          </section>

          <AnimatePresence mode="wait" initial={false}>
            <motion.section
              key={tipo}
              className={estilos.paso}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
            >
              {tipo === "aplicacion" ? (
                <>
                  <div className={estilos.detalleTitulo}>
                    <p className="rotulo">3 · Aplicación</p>
                    <button type="button" className={estilos.buscarApp} onClick={() => setConsultaApp((c) => (c === null ? "" : null))}>
                      <Icon nombre="buscar" tamano={16} />
                      Buscar
                    </button>
                  </div>
                  {consultaApp !== null ? (
                    <CampoLinea etiqueta="Buscar aplicación" etiquetaOculta caja valor={consultaApp} onChange={setConsultaApp} placeholder="Escribe el nombre de una aplicación" />
                  ) : null}
                  <div className={estilos.apps}>
                    {appsVisibles.map((a, i) => (
                      <motion.button
                        key={a.id}
                        type="button"
                        className={[estilos.app, a.id === appId ? estilos.appActiva : ""].join(" ")}
                        aria-pressed={a.id === appId}
                        onClick={() => setAppId(a.id)}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.03 }}
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.97 }}
                      >
                        <span className={estilos.monograma}>{a.inicial}</span>
                        {a.nombre}
                      </motion.button>
                    ))}
                  </div>
                  <div className={estilos.opciones}>
                    <CampoLinea etiqueta="Abrir con (opcional)" caja valor={argumentos} onChange={setArgumentos} placeholder="Carpeta o archivo, por ejemplo C:\proyectos" />
                    <Selector etiqueta="Si ya está abierta" caja opciones={OPCIONES_SI_ABIERTA} valor={siAbierta} onChange={setSiAbierta} />
                  </div>
                </>
              ) : null}

              {tipo === "navegador" ? (
                <>
                  <p className="rotulo">3 · Navegador</p>
                  <div className={estilos.navegadores}>
                    {NAVEGADORES_DETECTADOS.map((n, i) => (
                      <motion.button
                        key={n.id}
                        type="button"
                        className={[estilos.navegador, n.id === navegadorId ? estilos.navegadorActivo : ""].join(" ")}
                        aria-pressed={n.id === navegadorId}
                        onClick={() => setNavegadorId(n.id)}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.04 }}
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.96 }}
                      >
                        <Icon nombre="globo" tamano={24} />
                        {n.nombre}
                      </motion.button>
                    ))}
                  </div>

                  <div className={estilos.paginas}>
                    <div className={estilos.detalleTitulo}>
                      <p className="rotulo">Páginas a abrir</p>
                      <button type="button" className={estilos.perfil} onClick={() => setPerfil((p) => (p + 1) % PERFILES.length)} aria-label={`Perfil: ${PERFILES[perfil]}. Cambiar`}>
                        Perfil: {PERFILES[perfil]}
                      </button>
                    </div>
                    <AnimatePresence initial={false}>
                      {urls.map((u, i) => (
                        <motion.div
                          key={i}
                          layout
                          className={estilos.url}
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 44 }}
                          exit={{ opacity: 0, height: 0 }}
                        >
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
                        </motion.div>
                      ))}
                    </AnimatePresence>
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

              {tipo === "teclado" || tipo === "texto" || tipo === "comando" ? (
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
            </motion.section>
          </AnimatePresence>
        </div>

        <aside className={estilos.vista} aria-label="Vista previa del atajo">
          <div className={estilos.resumen}>
            <p className="rotulo">Vista previa</p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={resumen.frase}
                className={estilos.resumenFrase}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
              >
                {resumen.frase}
              </motion.p>
            </AnimatePresence>
            <ol className={estilos.resumenPasos}>
              <AnimatePresence initial={false}>
                {resumen.pasos.map((p, i) => (
                  <motion.li
                    key={`${i}-${p}`}
                    layout
                    className={estilos.resumenPaso}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0 }}
                  >
                    <span className={estilos.resumenNumero}>{i + 1}</span>
                    <span>{p}</span>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ol>
          </div>

          <div className={estilos.divisor} />

          <div className={estilos.probar}>
            <Boton variante="contorno" icono="reproducir" onClick={() => avisar(`Simulación: ${resumen.pasos[0] ?? "sin pasos"}`)}>
              Probar ahora
            </Boton>
            <p className={estilos.probarNota}>O haz el gesto frente a la cámara</p>
          </div>

          <div className={estilos.divisor} />

          <div className={estilos.ajustes}>
            <div className={estilos.ajuste}>
              <span>Pedir confirmación</span>
              <Interruptor activo={pedirConfirmacion} onChange={setPedirConfirmacion} etiqueta="Pedir confirmación" />
            </div>
            <div className={estilos.ajuste}>
              <span>Sostener el gesto 1 s</span>
              <Interruptor activo={sostener} onChange={setSostener} etiqueta="Sostener el gesto 1 segundo" />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}


