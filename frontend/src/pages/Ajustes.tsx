// Tarea 11 · spec frontend-app · pantalla de Ajustes: auto-inicio Windows, grabador de hotkeys globales (Voz, Cámara, Ambos) y cámara.
import { useCallback, useEffect, useState } from "react";
import { obtenerEstadoCamaraVirtual, type EstadoCamaraVirtualApi } from "../api/client";
import { useCamara } from "../camera/CamaraContext";
import { PRESETS_CAMARA } from "../camera/filtrosCamara";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { Interruptor } from "../components/ui/Interruptor";
import { Selector } from "../components/ui/Selector";
import {
  listarSalidasAudio,
  solicitarPermisoSalidasAudio,
  soportaEnrutamientoSalida,
  type DispositivoSalidaAudio,
} from "../lib/audioSalida";
import { PERFILES_CAMARA_VIRTUAL, type CalidadCamaraVirtual } from "../lib/camaraVirtual";
import {
  configurarAutoinicioWindows,
  esAppEscritorio,
  obtenerAutoinicioWindows,
} from "../lib/escritorio";
import { combinacionDesdeEvento, type HotkeysGlobales } from "../lib/hotkeys";
import type { NivelFiltroRuido } from "../lib/voskVoz";
import {
  probarSalidaVideollamada,
  probarVozSalida,
  VOCES_SALIDA,
  type VelocidadVoz,
} from "../speech/speak";
import { useAppState } from "../state/AppState";
import estilos from "./Ajustes.module.css";

const VELOCIDADES_VOZ: { id: VelocidadVoz; etiqueta: string }[] = [
  { id: "-15%", etiqueta: "Más lenta" },
  { id: "+0%", etiqueta: "Normal" },
  { id: "+10%", etiqueta: "Ágil" },
  { id: "+20%", etiqueta: "Rápida" },
];
const NIVELES_RUIDO: { id: NivelFiltroRuido; etiqueta: string }[] = [
  { id: "suave", etiqueta: "Suave" },
  { id: "medio", etiqueta: "Medio" },
  { id: "fuerte", etiqueta: "Fuerte" },
];

const FILAS_HOTKEY: { campo: keyof HotkeysGlobales; etiqueta: string; descripcion: string }[] = [
  {
    campo: "escucha",
    etiqueta: "Modo escucha (Voz y Cámara)",
    descripcion: "Activa o pausa ambos a la vez desde cualquier pantalla o app de Windows.",
  },
  {
    campo: "voz",
    etiqueta: "Micrófono (voz offline)",
    descripcion: "Activa o pausa solo el reconocimiento de comandos de voz.",
  },
  {
    campo: "camara",
    etiqueta: "Cámara (gestos)",
    descripcion: "Activa o pausa solo el modo escucha por cámara para gestos.",
  },
];

export function Ajustes() {
  const { dispositivos, dispositivoId, elegir, estado } = useCamara();
  const {
    modoEscucha,
    alternarModoEscucha,
    escuchaVoz,
    alternarEscuchaVoz,
    filtrarRuido,
    alternarFiltrarRuido,
    nivelFiltroRuido,
    setNivelFiltroRuido,
    modoVideollamada,
    setModoVideollamada,
    salidaVideollamadaId,
    elegirSalidaVideollamada,
    escucharEnParlantes,
    setEscucharEnParlantes,
    autoHablarVideollamada,
    setAutoHablarVideollamada,
    camaraVirtualActiva,
    setCamaraVirtualActiva,
    camaraVirtualSubtitulos,
    setCamaraVirtualSubtitulos,
    camaraVirtualPuntos,
    setCamaraVirtualPuntos,
    camaraVirtualCalidad,
    setCamaraVirtualCalidad,
    vozSalida,
    setVozSalida,
    velocidadVoz,
    setVelocidadVoz,
    filtrosCamara,
    aplicarPresetCamara,
    actualizarFiltroCamara,
    restablecerFiltrosCamara,
    hotkeys,
    actualizarHotkey,
    restablecerHotkeys,
    avisar,
  } = useAppState();
  const enEscritorio = esAppEscritorio();
  const soportaSink = soportaEnrutamientoSalida();
  const [probandoVoz, setProbandoVoz] = useState(false);
  const [autoinicio, setAutoinicio] = useState(false);
  const [grabandoCampo, setGrabandoCampo] = useState<keyof HotkeysGlobales | null>(null);
  const [salidasAudio, setSalidasAudio] = useState<DispositivoSalidaAudio[]>([]);
  const [cargandoSalidas, setCargandoSalidas] = useState(false);
  const [probandoVirtual, setProbandoVirtual] = useState(false);
  const [estadoCamVirtual, setEstadoCamVirtual] = useState<EstadoCamaraVirtualApi | null>(null);
  const [cargandoCamVirtual, setCargandoCamVirtual] = useState(false);

  const cargarEstadoCamVirtual = useCallback(async () => {
    setCargandoCamVirtual(true);
    try {
      const est = await obtenerEstadoCamaraVirtual();
      setEstadoCamVirtual(est);
    } catch {
      setEstadoCamVirtual(null);
    } finally {
      setCargandoCamVirtual(false);
    }
  }, []);

  useEffect(() => {
    void cargarEstadoCamVirtual();
  }, [cargarEstadoCamVirtual]);

  const cargarSalidas = useCallback(
    async (pedirPermiso = false) => {
      setCargandoSalidas(true);
      try {
        const lista = pedirPermiso ? await solicitarPermisoSalidasAudio() : await listarSalidasAudio();
        setSalidasAudio(lista);
        if (!salidaVideollamadaId && lista.length > 0) {
          const preferida = lista.find((d) => d.esCableVirtual) ?? lista[0]!;
          elegirSalidaVideollamada(preferida.id, preferida.etiqueta);
        }
      } catch {
        setSalidasAudio([]);
      } finally {
        setCargandoSalidas(false);
      }
    },
    [salidaVideollamadaId, elegirSalidaVideollamada],
  );

  useEffect(() => {
    void cargarSalidas(false);
  }, [cargarSalidas]);

  const hayCableVirtual = salidasAudio.some((d) => d.esCableVirtual);

  const alternarVideollamada = (activar: boolean) => {
    if (activar && !salidaVideollamadaId && salidasAudio.length > 0) {
      const preferida = salidasAudio.find((d) => d.esCableVirtual) ?? salidasAudio[0]!;
      elegirSalidaVideollamada(preferida.id, preferida.etiqueta);
    }
    setModoVideollamada(activar);
    avisar(activar ? "Modo videollamada activado." : "Modo videollamada desactivado.");
  };

  const probarMicroVirtual = async () => {
    const idDestino = salidaVideollamadaId || salidasAudio[0]?.id || "default";
    setProbandoVirtual(true);
    try {
      await probarSalidaVideollamada(idDestino, escucharEnParlantes);
      const nombre = salidasAudio.find((d) => d.id === idDestino)?.etiqueta ?? "dispositivo elegido";
      avisar(`Audio de prueba enviado a «${nombre}».`);
    } catch (e) {
      avisar(e instanceof Error ? e.message : "No se pudo probar la salida de audio.");
    } finally {
      setProbandoVirtual(false);
    }
  };

  useEffect(() => {
    if (!enEscritorio) return;
    let vigente = true;
    obtenerAutoinicioWindows()
      .then((activo) => {
        if (vigente) setAutoinicio(activo);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [enEscritorio]);

  // Captura en vivo la nueva combinación de teclas cuando el usuario pulsa un botón de atajo.
  useEffect(() => {
    if (!grabandoCampo) {
      delete document.body.dataset.grabandoHotkey;
      return;
    }
    document.body.dataset.grabandoHotkey = "true";

    const alTecla = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setGrabandoCampo(null);
        return;
      }
      const combo = combinacionDesdeEvento(e);
      if (!combo) return;

      const duplicado = (Object.entries(hotkeys) as [keyof HotkeysGlobales, string][]).find(
        ([k, v]) => k !== grabandoCampo && v.toLowerCase() === combo.toLowerCase(),
      );
      if (duplicado) {
        avisar(`«${combo}» ya está asignado a otro atajo. Elige una combinación diferente.`);
        return;
      }

      actualizarHotkey(grabandoCampo, combo);
      setGrabandoCampo(null);
      avisar(`Atajo actualizado a «${combo}»`);
    };

    window.addEventListener("keydown", alTecla, true);
    return () => {
      window.removeEventListener("keydown", alTecla, true);
      delete document.body.dataset.grabandoHotkey;
    };
  }, [grabandoCampo, hotkeys, actualizarHotkey, avisar]);

  const cambiarAutoinicio = (habilitar: boolean) => {
    setAutoinicio(habilitar);
    configurarAutoinicioWindows(habilitar)
      .then((ok) => {
        setAutoinicio(ok);
        avisar(ok ? "Señas Vivas se abrirá al encender tu PC." : "Inicio automático con Windows desactivado.");
      })
      .catch((e: unknown) => {
        setAutoinicio(!habilitar);
        avisar(e instanceof Error ? e.message : "No se pudo cambiar el inicio automático.");
      });
  };

  const etiquetas = dispositivos.map((d) => d.etiqueta);
  const actual = dispositivos.find((d) => d.id === dispositivoId)?.etiqueta ?? etiquetas[0] ?? "";

  return (
    <div className={estilos.pagina}>
      <PageHeader rotulo="Preferencias" titulo="Ajustes" />
      <div className={estilos.lista}>
        {enEscritorio ? (
          <section className={estilos.fila}>
            <div className={estilos.textos}>
              <h2 className={estilos.nombre}>Abrir al encender Windows</h2>
              <p className={estilos.detalle}>
                Inicia Señas Vivas automáticamente cuando prendes tu computador, lista para tus gestos y comandos de voz.
              </p>
            </div>
            <Interruptor
              activo={autoinicio}
              onChange={cambiarAutoinicio}
              etiqueta="Abrir Señas Vivas al encender Windows"
            />
          </section>
        ) : null}

        <section className={estilos.bloqueHotkeys}>
          <div className={estilos.hotkeysCabecera}>
            <div className={estilos.textos}>
              <h2 className={estilos.nombre}>Atajos globales de teclado</h2>
              <p className={estilos.detalle}>
                Haz clic en cualquier combinación y pulsa tus teclas (ej. Ctrl + Shift + G). Funcionan desde cualquier pantalla o app de Windows.
              </p>
            </div>
            <button
              type="button"
              className={estilos.restablecerBtn}
              onClick={() => {
                setGrabandoCampo(null);
                restablecerHotkeys();
                avisar("Combinaciones de teclas restablecidas.");
              }}
            >
              Restablecer
            </button>
          </div>

          <div className={estilos.hotkeysLista}>
            {FILAS_HOTKEY.map((item) => {
              const grabando = grabandoCampo === item.campo;
              return (
                <div key={item.campo} className={estilos.hotkeyFila}>
                  <div className={estilos.hotkeyTextos}>
                    <span className={estilos.hotkeyEtiqueta}>{item.etiqueta}</span>
                    <span className={estilos.hotkeyDesc}>{item.descripcion}</span>
                  </div>
                  <button
                    type="button"
                    className={[estilos.hotkeyTecla, grabando ? estilos.hotkeyGrabando : ""].join(" ")}
                    onClick={() => setGrabandoCampo(grabando ? null : item.campo)}
                    title="Haz clic para cambiar esta combinación"
                  >
                    {grabando ? "Pulsa teclas… (Esc)" : hotkeys[item.campo]}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <section className={estilos.bloqueHotkeys} id="videollamada">
          <div className={estilos.hotkeysCabecera}>
            <div className={estilos.textos}>
              <h2 className={estilos.nombre}>Micrófono virtual (Google Meet / Teams / Zoom)</h2>
              <p className={estilos.detalle}>
                Envía la voz traducida de tus señas a un cable de audio virtual (como VB-CABLE) para que otras personas te escuchen en videollamadas.
              </p>
            </div>
            <Interruptor
              activo={modoVideollamada}
              onChange={alternarVideollamada}
              etiqueta="Activar modo videollamada"
            />
          </div>

          {!soportaSink ? (
            <p className={estilos.avisoVirtual}>
              Este navegador no permite elegir una salida de audio específica (setSinkId). Usa la app de escritorio o Edge/Chrome.
            </p>
          ) : (
            <div className={estilos.virtualCuerpo}>
              <div className={estilos.virtualFilaSelect}>
                <div className={estilos.virtualSelectCol}>
                  <label htmlFor="salida-videollamada" className={estilos.virtualEtiqueta}>
                    Dispositivo de salida para videollamadas
                  </label>
                  <select
                    id="salida-videollamada"
                    className={estilos.virtualSelect}
                    value={salidaVideollamadaId}
                    onChange={(e) => {
                      const elegido = salidasAudio.find((d) => d.id === e.target.value);
                      if (elegido) elegirSalidaVideollamada(elegido.id, elegido.etiqueta);
                    }}
                  >
                    {salidasAudio.length === 0 ? (
                      <option value="">Sin dispositivos detectados — pulsa Recargar</option>
                    ) : (
                      salidasAudio.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.esCableVirtual ? `★ ${d.etiqueta} (Cable virtual)` : d.etiqueta}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <button
                  type="button"
                  className={estilos.restablecerBtn}
                  disabled={cargandoSalidas}
                  onClick={() => void cargarSalidas(true)}
                >
                  {cargandoSalidas ? "Buscando…" : "Recargar"}
                </button>
              </div>

              {hayCableVirtual ? (
                <div className={estilos.virtualEstadoOk}>
                  <Icon nombre="volumen" tamano={15} />
                  <span>
                    Cable virtual detectado. Elige <strong>CABLE Input</strong> aquí y selecciona{" "}
                    <strong>CABLE Output</strong> como micrófono en Google Meet o Teams.
                  </span>
                </div>
              ) : (
                <div className={estilos.virtualGuia}>
                  <p>
                    <strong>¿No ves CABLE Input?</strong> Instala el driver gratuito{" "}
                    <a
                      href="https://vb-audio.com/Cable/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={estilos.virtualEnlace}
                    >
                      VB-CABLE (vb-audio.com)
                    </a>
                    , pulsa <strong>Recargar</strong> y selecciona:
                  </p>
                  <ol className={estilos.virtualPasos}>
                    <li>En Señas Vivas (arriba): <code>CABLE Input (VB-Audio Virtual Cable)</code></li>
                    <li>En Google Meet / Teams / Zoom (Micrófono): <code>CABLE Output (VB-Audio Virtual Cable)</code></li>
                  </ol>
                </div>
              )}

              <div className={estilos.virtualOpciones}>
                <div className={estilos.virtualOpcion}>
                  <div className={estilos.hotkeyTextos}>
                    <span className={estilos.hotkeyEtiqueta}>Escuchar también en mis parlantes</span>
                    <span className={estilos.hotkeyDesc}>
                      Reproduce una copia local para confirmar lo que están escuchando en la llamada.
                    </span>
                  </div>
                  <Interruptor
                    activo={escucharEnParlantes}
                    onChange={setEscucharEnParlantes}
                    etiqueta="Escuchar también en mis parlantes"
                  />
                </div>
                <div className={estilos.virtualOpcion}>
                  <div className={estilos.hotkeyTextos}>
                    <span className={estilos.hotkeyEtiqueta}>Hablar automáticamente al traducir</span>
                    <span className={estilos.hotkeyDesc}>
                      En la pantalla Traducir, lee en voz alta cada frase nueva sin tener que pulsar el botón.
                    </span>
                  </div>
                  <Interruptor
                    activo={autoHablarVideollamada}
                    onChange={setAutoHablarVideollamada}
                    etiqueta="Hablar automáticamente al traducir"
                  />
                </div>
              </div>

              <div className={estilos.virtualAcciones}>
                <Boton
                  variante="contorno"
                  compacto
                  icono="volumen"
                  disabled={probandoVirtual || salidasAudio.length === 0}
                  onClick={() => void probarMicroVirtual()}
                >
                  {probandoVirtual ? "Enviando audio…" : "Probar micrófono virtual"}
                </Boton>
              </div>
            </div>
          )}
        </section>

        <section className={estilos.bloqueHotkeys} id="camara-virtual">
          <div className={estilos.hotkeysCabecera}>
            <div className={estilos.textos}>
              <h2 className={estilos.nombre}>Cámara virtual con subtítulos en vivo</h2>
              <p className={estilos.detalle}>
                Comparte tu cámara desde Traducir hacia Google Meet, Teams o Zoom con subtítulos grandes de tus señas en tiempo real (sin bloquear tu webcam).
              </p>
            </div>
            <Interruptor
              activo={camaraVirtualActiva}
              onChange={(v) => {
                setCamaraVirtualActiva(v);
                avisar(v ? "Cámara virtual lista al abrir Traducir." : "Cámara virtual desactivada.");
              }}
              etiqueta="Activar cámara virtual con subtítulos"
            />
          </div>

          <div className={estilos.virtualCuerpo}>
            {estadoCamVirtual?.disponible ? (
              <div className={estilos.virtualEstadoOk}>
                <Icon nombre="ventana" tamano={15} />
                <span>
                  Driver detectado: <strong>{estadoCamVirtual.driver_detectado || estadoCamVirtual.dispositivo}</strong>.
                  {" "}En Google Meet o Teams elige esa cámara y activa <strong>Cámara virtual</strong> en la pantalla Traducir.
                </span>
              </div>
            ) : (
              <div className={estilos.virtualGuia}>
                <p>
                  <strong>{estadoCamVirtual ? estadoCamVirtual.mensaje : "Comprobando driver de cámara virtual…"}</strong>
                </p>
                <ol className={estilos.virtualPasos}>
                  <li>
                    Instala{" "}
                    <a
                      href="https://obsproject.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={estilos.virtualEnlace}
                    >
                      OBS Studio
                    </a>{" "}
                    (no necesitas dejarlo abierto, solo registra el driver <code>OBS Virtual Camera</code>)
                  </li>
                  <li>Pulsa <strong>Recargar estado</strong> aquí y selecciona <code>OBS Virtual Camera</code> en Google Meet o Teams</li>
                </ol>
              </div>
            )}

            <div className={estilos.virtualOpciones}>
              <div className={estilos.virtualOpcion}>
                <div className={estilos.hotkeyTextos}>
                  <span className={estilos.hotkeyEtiqueta}>Mostrar subtítulos en el video</span>
                  <span className={estilos.hotkeyDesc}>
                    Dibuja una barra inferior legible con la frase traducida y las glosas LSC en vivo.
                  </span>
                </div>
                <Interruptor
                  activo={camaraVirtualSubtitulos}
                  onChange={setCamaraVirtualSubtitulos}
                  etiqueta="Mostrar subtítulos en el video"
                />
              </div>
              <div className={estilos.virtualOpcion}>
                <div className={estilos.hotkeyTextos}>
                  <span className={estilos.hotkeyEtiqueta}>Mostrar puntos de seguimiento de manos</span>
                  <span className={estilos.hotkeyDesc}>
                    Superpone el esqueleto verde sobre tus manos en la cámara virtual (útil para demostraciones).
                  </span>
                </div>
                <Interruptor
                  activo={camaraVirtualPuntos}
                  onChange={setCamaraVirtualPuntos}
                  etiqueta="Mostrar puntos de seguimiento de manos"
                />
              </div>
              <div className={estilos.virtualSelectCol}>
                <span className={estilos.virtualEtiqueta}>Fluidez / resolución en videollamada</span>
                <div className={estilos.nivelesRuido} role="radiogroup" aria-label="Fluidez de la cámara virtual">
                  {(["fluida", "balanceada", "hd"] as CalidadCamaraVirtual[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={camaraVirtualCalidad === id}
                      className={[estilos.nivelBtn, camaraVirtualCalidad === id ? estilos.nivelBtnActivo : ""].join(" ")}
                      onClick={() => setCamaraVirtualCalidad(id)}
                    >
                      {PERFILES_CAMARA_VIRTUAL[id].nombre}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className={estilos.virtualAcciones}>
              <button
                type="button"
                className={estilos.restablecerBtn}
                disabled={cargandoCamVirtual}
                onClick={() => void cargarEstadoCamVirtual()}
              >
                {cargandoCamVirtual ? "Comprobando…" : "Recargar estado"}
              </button>
            </div>
          </div>
        </section>

        <section className={estilos.fila}>
          <div className={estilos.textos}>
            <h2 className={estilos.nombre}>Escucha por voz offline (Vosk)</h2>
            <p className={estilos.detalle}>
              Mantiene el micrófono escuchando tus comandos de voz en segundo plano mientras la app esté abierta.
            </p>
          </div>
          <Interruptor activo={escuchaVoz} onChange={alternarEscuchaVoz} etiqueta="Escucha por voz offline" />
        </section>

        <section className={estilos.fila}>
          <div className={estilos.textos}>
            <h2 className={estilos.nombre}>Quitar ruido externo</h2>
            <p className={estilos.detalle}>
              Aplica filtro de banda de voz (110–3800 Hz), cancelación de eco y puerta de ruido para ignorar ventiladores, voces lejanas y sonido ambiente.
            </p>
            {filtrarRuido ? (
              <div className={estilos.nivelesRuido} role="radiogroup" aria-label="Intensidad del filtro de ruido">
                {NIVELES_RUIDO.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    role="radio"
                    aria-checked={nivelFiltroRuido === n.id}
                    className={[estilos.nivelBtn, nivelFiltroRuido === n.id ? estilos.nivelBtnActivo : ""].join(" ")}
                    onClick={() => setNivelFiltroRuido(n.id)}
                  >
                    {n.etiqueta}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <Interruptor activo={filtrarRuido} onChange={alternarFiltrarRuido} etiqueta="Quitar ruido externo" />
        </section>

        <section className={estilos.fila}>
          <div className={estilos.textos}>
            <h2 className={estilos.nombre}>Modo escucha por cámara</h2>
            <p className={estilos.detalle}>Vigila la cámara para activar tus atajos con gestos.</p>
          </div>
          <Interruptor activo={modoEscucha} onChange={alternarModoEscucha} etiqueta="Modo escucha por cámara" />
        </section>

        <section className={estilos.fila}>
          <div className={estilos.textos}>
            <h2 className={estilos.nombre}>Cámara</h2>
            <p className={estilos.detalle}>
              {etiquetas.length > 0
                ? "La cámara que se usa para captar tus señas. El video nunca se guarda ni se envía."
                : estado === "negada"
                  ? "No hay permiso para usar la cámara. Actívalo en el navegador y abre Traducir."
                  : "Abre Traducir o Registrar seña para dar permiso y ver las cámaras disponibles."}
            </p>
          </div>
          <div className={estilos.control}>
            {etiquetas.length > 0 ? (
              <Selector
                etiqueta="Cámara"
                caja
                opciones={etiquetas}
                valor={actual}
                onChange={(valor) => {
                  const encontrada = dispositivos.find((d) => d.etiqueta === valor);
                  if (encontrada) elegir(encontrada.id);
                }}
              />
            ) : null}
          </div>
        </section>

        <section className={estilos.bloqueHotkeys} id="filtros-camara">
          <div className={estilos.hotkeysCabecera}>
            <div className={estilos.textos}>
              <h2 className={estilos.nombre}>Filtros de cámara e iluminación</h2>
              <p className={estilos.detalle}>
                Mejora el brillo, contraste y color en tiempo real tanto en tu vista como en los píxeles que analiza MediaPipe para detectar mejor las manos y en la Cámara virtual.
              </p>
            </div>
            <button
              type="button"
              className={estilos.restablecerBtn}
              onClick={() => {
                restablecerFiltrosCamara();
                avisar("Filtros de cámara restablecidos a Natural.");
              }}
            >
              Restablecer
            </button>
          </div>

          <div className={estilos.presetsGrid} role="radiogroup" aria-label="Preset de iluminación de cámara">
            {PRESETS_CAMARA.map((p) => {
              const activo = filtrosCamara.preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  className={[estilos.presetTarjeta, activo ? estilos.presetTarjetaActiva : ""].join(" ")}
                  onClick={() => aplicarPresetCamara(p.id)}
                >
                  <span className={estilos.presetNombre}>{p.nombre}</span>
                  <span className={estilos.presetDesc}>{p.descripcion}</span>
                </button>
              );
            })}
          </div>

          <div className={estilos.slidersCamara}>
            <label className={estilos.sliderFila}>
              <span className={estilos.sliderCabecera}>
                <span>Brillo / iluminación</span>
                <span className={estilos.sliderValor}>{filtrosCamara.brillo}%</span>
              </span>
              <input
                type="range"
                min={70}
                max={160}
                step={2}
                className={estilos.sliderInput}
                value={filtrosCamara.brillo}
                onChange={(e) => actualizarFiltroCamara("brillo", Number(e.target.value))}
              />
            </label>
            <label className={estilos.sliderFila}>
              <span className={estilos.sliderCabecera}>
                <span>Contraste (nitidez de manos)</span>
                <span className={estilos.sliderValor}>{filtrosCamara.contraste}%</span>
              </span>
              <input
                type="range"
                min={80}
                max={150}
                step={2}
                className={estilos.sliderInput}
                value={filtrosCamara.contraste}
                onChange={(e) => actualizarFiltroCamara("contraste", Number(e.target.value))}
              />
            </label>
            <label className={estilos.sliderFila}>
              <span className={estilos.sliderCabecera}>
                <span>Saturación de color</span>
                <span className={estilos.sliderValor}>{filtrosCamara.saturacion}%</span>
              </span>
              <input
                type="range"
                min={70}
                max={150}
                step={2}
                className={estilos.sliderInput}
                value={filtrosCamara.saturacion}
                onChange={(e) => actualizarFiltroCamara("saturacion", Number(e.target.value))}
              />
            </label>
          </div>
        </section>

        <section className={estilos.bloqueHotkeys} id="voz-salida">
          <div className={estilos.hotkeysCabecera}>
            <div className={estilos.textos}>
              <h2 className={estilos.nombre}>Voz de salida (modelos neurales gratuitos)</h2>
              <p className={estilos.detalle}>
                Elige una voz neural natural sin API key (Colombia, México, Argentina o España) o la voz offline de Windows. Se usa en Traducir, Atajos y Videollamadas.
              </p>
            </div>
          </div>

          <div className={estilos.virtualCuerpo}>
            <div className={estilos.virtualFilaSelect}>
              <div className={estilos.virtualSelectCol}>
                <label htmlFor="selector-voz-natural" className={estilos.virtualEtiqueta}>
                  Voz activa
                </label>
                <select
                  id="selector-voz-natural"
                  className={estilos.virtualSelect}
                  value={vozSalida}
                  onChange={(e) => setVozSalida(e.target.value)}
                >
                  {VOCES_SALIDA.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nombre} — {v.detalle}
                    </option>
                  ))}
                </select>
              </div>
              <Boton
                variante="contorno"
                compacto
                icono="volumen"
                disabled={probandoVoz}
                onClick={() => {
                  setProbandoVoz(true);
                  void probarVozSalida(vozSalida, velocidadVoz)
                    .then(() => {
                      const info = VOCES_SALIDA.find((v) => v.id === vozSalida);
                      avisar(`Reproduciendo muestra con «${info?.nombre ?? vozSalida}».`);
                    })
                    .catch((e: unknown) =>
                      avisar(e instanceof Error ? e.message : "No se pudo reproducir la voz de prueba."),
                    )
                    .finally(() => setProbandoVoz(false));
                }}
              >
                {probandoVoz ? "Sonando…" : "Probar voz"}
              </Boton>
            </div>

            <div className={estilos.virtualSelectCol}>
              <span className={estilos.virtualEtiqueta}>Velocidad de lectura</span>
              <div className={estilos.nivelesRuido} role="radiogroup" aria-label="Velocidad de lectura de la voz">
                {VELOCIDADES_VOZ.map((vel) => (
                  <button
                    key={vel.id}
                    type="button"
                    role="radio"
                    aria-checked={velocidadVoz === vel.id}
                    className={[estilos.nivelBtn, velocidadVoz === vel.id ? estilos.nivelBtnActivo : ""].join(" ")}
                    onClick={() => setVelocidadVoz(vel.id)}
                  >
                    {vel.etiqueta}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
