// Pantalla «Loto»: flor de loto interactiva, acción principal de inicio, selector de modelo SelectIris y preferencias unificadas.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ModeloAgenteOpcion, ProveedorAgenteId } from "../api/client";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { Interruptor } from "../components/ui/Interruptor";
import { SelectIris } from "../components/ui/SelectIris";
import { CATALOGO_MODELOS_RESPALDO } from "../lib/agenteConfig";
import { listarFlujosGuardados } from "../lib/flujosGuardados";
import { useAppState } from "../state/AppState";
import { usePulso } from "../state/PulsoContext";
import estilos from "./Agente.module.css";

const ATAJOS_PULSO = [
  "Ctrl + Alt + P",
  "Ctrl + Shift + Space",
  "Alt + Space",
  "Ctrl + Alt + Space",
  "Ctrl + Shift + P",
];

const PROVEEDORES_RESPALDO: Array<{ id: ProveedorAgenteId; nombre: string }> = [
  { id: "gemini", nombre: "Google Gemini" },
  { id: "claude", nombre: "Anthropic Claude" },
  { id: "openai", nombre: "OpenAI" },
  { id: "openrouter", nombre: "OpenRouter" },
  { id: "ollama", nombre: "Ollama (local)" },
];

export function Agente() {
  const { avisar } = useAppState();
  const navegar = useNavigate();
  const {
    config,
    actualizarConfig,
    proveedores,
    recargarProveedores,
    tieneClaveConfigurada,
    activo,
    detalleFase,
    ejecutando,
    confirmacion,
    ultimoError,
    limpiarError,
    alternarPulso,
    enviarOrden,
    pararEjecucion,
    responderConfirmacion,
  } = usePulso();

  const [modoModeloCustom, setModoModeloCustom] = useState(false);
  const [ordenManual, setOrdenManual] = useState("");
  const [prefsAbiertas, setPrefsAbiertas] = useState(false);
  const [flujosGuardados, setFlujosGuardados] = useState(() => listarFlujosGuardados());
  const inputOrdenRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void recargarProveedores();
    setFlujosGuardados(listarFlujosGuardados());
  }, [recargarProveedores]);

  const proveedorActual = useMemo(
    () => proveedores.find((p) => p.id === config.proveedor) ?? null,
    [proveedores, config.proveedor],
  );

  const listaProveedores = useMemo(
    () =>
      proveedores.length > 0
        ? proveedores.map((p) => ({ id: p.id, nombre: p.nombre }))
        : PROVEEDORES_RESPALDO,
    [proveedores],
  );

  const opcionesModelos = useMemo<ModeloAgenteOpcion[]>(() => {
    if (proveedorActual?.modelos_detalle && proveedorActual.modelos_detalle.length > 0) {
      return proveedorActual.modelos_detalle;
    }
    if (proveedorActual?.modelos && proveedorActual.modelos.length > 0) {
      return proveedorActual.modelos.map((id) => ({ id, etiqueta: id, nota: "" }));
    }
    return CATALOGO_MODELOS_RESPALDO[config.proveedor];
  }, [config.proveedor, proveedorActual]);

  const modeloEstaEnLista = useMemo(
    () => opcionesModelos.some((m) => m.id === config.modelo),
    [opcionesModelos, config.modelo],
  );
  const modeloSeleccionadoInfo = useMemo(
    () => opcionesModelos.find((m) => m.id === config.modelo) ?? null,
    [opcionesModelos, config.modelo],
  );

  const claveLista = tieneClaveConfigurada(config.proveedor);

  const ejemplosRapidos = useMemo(() => {
    const primerFlujo = flujosGuardados[0]?.nombre;
    return [
      "Abre YouTube y pon música",
      "Resume lo que ves en pantalla",
      primerFlujo ? `Ejecuta mi flujo ${primerFlujo}` : "Abre Paint y dibuja un sol",
    ];
  }, [flujosGuardados]);

  const resumenPreferencias = useMemo(() => {
    const activas: string[] = [];
    if (config.lecturaVoz) activas.push("Voz");
    if (config.modoSkydive) activas.push("Pantalla");
    if (config.hablarRespuesta) activas.push("Respuesta hablada");
    if (config.mostrarBarraFlotante) activas.push("Barra superior");
    if (config.confirmarAcciones) activas.push("Confirmar");
    if (config.iniciarLotoSiempre) activas.push("Auto-inicio");
    if (config.usarMcp) activas.push("MCP");
    return activas.length > 0 ? activas.slice(0, 4).join(" · ") : "Todas las opciones pausadas";
  }, [
    config.lecturaVoz,
    config.modoSkydive,
    config.hablarRespuesta,
    config.mostrarBarraFlotante,
    config.confirmarAcciones,
    config.iniciarLotoSiempre,
    config.usarMcp,
  ]);

  const cambiarProveedor = (nuevo: ProveedorAgenteId) => {
    const info = proveedores.find((p) => p.id === nuevo);
    const defecto = info?.defecto ?? CATALOGO_MODELOS_RESPALDO[nuevo][0]?.id ?? config.modelo;
    setModoModeloCustom(false);
    actualizarConfig({ proveedor: nuevo, modelo: defecto });
    if (nuevo !== "ollama" && !tieneClaveConfigurada(nuevo)) {
      const nombreProv = info?.nombre ?? PROVEEDORES_RESPALDO.find((p) => p.id === nuevo)?.nombre ?? nuevo;
      avisar(`Aún no hay una clave API guardada para ${nombreProv}. Configúrala en Ajustes.`);
    }
  };

  const errorMencionaClave =
    ultimoError !== null &&
    (ultimoError.toLowerCase().includes("clave") || ultimoError.toLowerCase().includes("api"));

  const florActiva = activo || ejecutando;

  return (
    <div className={[estilos.pagina, florActiva ? estilos.paginaActiva : ""].join(" ")}>
      <PageHeader
        rotulo="Asistente personal"
        titulo="Loto"
        acciones={
          <Boton
            variante="contorno"
            compacto
            icono="ajustes"
            onClick={() => navegar(`/ajustes?tab=claves&proveedor=${encodeURIComponent(config.proveedor)}`)}
          >
            {claveLista ? "Claves API" : "Configurar clave API"}
          </Boton>
        }
      />

      <div className={estilos.zonaCentrada}>
        <div className={estilos.contenedorSimple}>
        {/* ---------- Zona protagonista: Flor de Loto + Iniciar + Modelo ---------- */}
        <section className={[estilos.escenarioHero, florActiva ? estilos.escenarioHeroActivo : ""].join(" ")}>
          <button
            type="button"
            className={estilos.botonFlor}
            onClick={alternarPulso}
            aria-pressed={activo}
            aria-label={
              activo
                ? "Flor de Loto activa. Pulsa para pausar a Loto."
                : "Flor de Loto en reposo. Pulsa para iniciar a Loto."
            }
          >
            <svg
              viewBox="0 0 200 165"
              className={[estilos.svgLoto, florActiva ? estilos.florAbierta : ""].join(" ")}
              aria-hidden="true"
            >
              <defs>
                <radialGradient id="lotoAuraHero" cx="50%" cy="58%" r="50%">
                  <stop
                    offset="0%"
                    stopColor={florActiva ? "#D7FF3F" : "#8B7CE8"}
                    stopOpacity={florActiva ? "0.34" : "0.26"}
                  />
                  <stop offset="60%" stopColor="#4AB8C4" stopOpacity="0.1" />
                  <stop offset="100%" stopColor="#0B0C0E" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="lotoPetaloExt" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#A799F2" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#33415C" stopOpacity="0.34" />
                </linearGradient>
                <linearGradient id="lotoPetaloMed" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#D7FF3F" stopOpacity="0.62" />
                  <stop offset="48%" stopColor="#6AC2B8" stopOpacity="0.48" />
                  <stop offset="100%" stopColor="#22304A" stopOpacity="0.42" />
                </linearGradient>
                <linearGradient id="lotoPetaloCentro" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#ECFF9E" stopOpacity="0.92" />
                  <stop offset="55%" stopColor="#8CE0B0" stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#273A54" stopOpacity="0.54" />
                </linearGradient>
              </defs>

              <ellipse cx="100" cy="100" rx="82" ry="62" fill="url(#lotoAuraHero)" className={estilos.auraPulso} />
              <ellipse cx="100" cy="134" rx="58" ry="8" fill="none" stroke="rgba(215,255,63,0.16)" strokeWidth="1" />
              <ellipse cx="100" cy="134" rx="38" ry="4.5" fill="none" stroke="rgba(167,153,242,0.2)" strokeWidth="0.9" />

              <path
                className={[estilos.petalo, estilos.petaloIzqExt].join(" ")}
                d="M100 128 C72 124, 48 102, 52 70 C68 78, 86 96, 100 128 Z"
                fill="url(#lotoPetaloExt)"
                stroke="rgba(196,188,255,0.45)"
                strokeWidth="1.1"
              />
              <path
                className={[estilos.petalo, estilos.petaloDerExt].join(" ")}
                d="M100 128 C128 124, 152 102, 148 70 C132 78, 114 96, 100 128 Z"
                fill="url(#lotoPetaloExt)"
                stroke="rgba(196,188,255,0.45)"
                strokeWidth="1.1"
              />
              <path
                className={[estilos.petalo, estilos.petaloIzqMed].join(" ")}
                d="M100 128 C74 116, 62 84, 72 50 C88 64, 96 90, 100 128 Z"
                fill="url(#lotoPetaloMed)"
                stroke="rgba(215,255,63,0.42)"
                strokeWidth="1.1"
              />
              <path
                className={[estilos.petalo, estilos.petaloDerMed].join(" ")}
                d="M100 128 C126 116, 138 84, 128 50 C112 64, 104 90, 100 128 Z"
                fill="url(#lotoPetaloMed)"
                stroke="rgba(215,255,63,0.42)"
                strokeWidth="1.1"
              />
              <path
                className={[estilos.petalo, estilos.petaloCentro].join(" ")}
                d="M100 128 C82 106, 80 68, 100 32 C120 68, 118 106, 100 128 Z"
                fill="url(#lotoPetaloCentro)"
                stroke="rgba(236,255,158,0.72)"
                strokeWidth="1.2"
              />
              <g className={estilos.corazonLoto}>
                <circle cx="100" cy="102" r="10" fill="#D7FF3F" fillOpacity="0.28" />
                <circle cx="100" cy="102" r="4.5" fill="#ECFF9E" />
              </g>
            </svg>
          </button>

          <div className={estilos.estadoBloque} aria-live="polite">
            <div className={estilos.estadoTituloFila}>
              {florActiva ? (
                <span className={estilos.ondasActivas} aria-hidden="true">
                  <span className={estilos.barraOnda} style={{ animationDelay: "0ms" }} />
                  <span className={estilos.barraOnda} style={{ animationDelay: "140ms" }} />
                  <span className={estilos.barraOnda} style={{ animationDelay: "280ms" }} />
                  <span className={estilos.barraOnda} style={{ animationDelay: "420ms" }} />
                </span>
              ) : null}
              <h2 className={estilos.pulsoTitulo}>
                {ejecutando
                  ? detalleFase || "Pensando…"
                  : activo
                    ? "Loto te está escuchando…"
                    : "Loto está listo para ayudarte"}
              </h2>
            </div>
            <p className={estilos.pulsoSub}>
              {activo
                ? `Habla con naturalidad desde cualquier ventana. Pulsa Esc para cancelar a mitad de frase o ${config.atajoTecla} para pausar.`
                : "Háblale para abrir apps, buscar información, escribir texto o ejecutar tus flujos desde cualquier ventana."}
            </p>
          </div>

          {/* Botón protagonista ópticamente centrado + atajo sutil centrado debajo */}
          <div className={estilos.pulsoAccionesBloque}>
            <div className={estilos.pulsoAcciones}>
              <button
                type="button"
                className={[estilos.botonPulso, activo ? estilos.botonPulsoActivo : ""].join(" ")}
                aria-pressed={activo}
                aria-label={
                  activo
                    ? "Pausar Loto: detiene la escucha de voz y lectura de pantalla"
                    : "Iniciar Loto: comienza a escuchar tus órdenes por voz y pantalla"
                }
                onClick={alternarPulso}
              >
                <span className={estilos.iconoPlayPausa} aria-hidden="true">
                  {activo ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="6" y="5" width="4" height="14" rx="1" />
                      <rect x="14" y="5" width="4" height="14" rx="1" />
                    </svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  )}
                </span>
                <span>{activo ? "Pausar Loto" : "Iniciar Loto"}</span>
              </button>

              {ejecutando ? (
                <button
                  type="button"
                  className={estilos.botonParar}
                  onClick={() => void pararEjecucion()}
                >
                  Detener (Esc)
                </button>
              ) : null}
            </div>

            <div className={estilos.filaAtajoYBarra}>
              <span className={estilos.pistaAtajo}>
                Atajo global <kbd className={estilos.kbdAtajo}>{config.atajoTecla}</kbd>
              </span>

              {florActiva ? (
                config.mostrarBarraFlotante ? (
                  <div className={estilos.controlesBarra}>
                    <button
                      type="button"
                      className={estilos.botonBarraSecundario}
                      onClick={() =>
                        actualizarConfig({
                          barraFlotanteMinimizada: !config.barraFlotanteMinimizada,
                        })
                      }
                    >
                      {config.barraFlotanteMinimizada ? "Expandir barra" : "Minimizar barra"}
                    </button>
                    <button
                      type="button"
                      className={estilos.botonBarraSecundario}
                      onClick={() => actualizarConfig({ mostrarBarraFlotante: false })}
                    >
                      Ocultar barra
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={estilos.botonBarraSecundario}
                    onClick={() =>
                      actualizarConfig({
                        mostrarBarraFlotante: true,
                        barraFlotanteMinimizada: false,
                      })
                    }
                  >
                    Mostrar barra superior
                  </button>
                )
              ) : null}
            </div>
          </div>

          {/* Selector de Proveedor y Modelo con el mismo diseño SelectIris + aviso minimalista de API key */}
          <div className={estilos.gridModeloHero}>
            <div className={estilos.campo}>
              <span className="rotulo">Proveedor</span>
              <SelectIris
                ariaLabel="Proveedor de modelo"
                valor={config.proveedor}
                opciones={listaProveedores.map((p) => ({ valor: p.id, etiqueta: p.nombre }))}
                onChange={(v) => cambiarProveedor(v as ProveedorAgenteId)}
              />
              {!claveLista ? (
                <span className={estilos.avisoSinClave}>
                  Sin clave API configurada ·{" "}
                  <button
                    type="button"
                    className={estilos.enlaceSinClave}
                    onClick={() => navegar(`/ajustes?tab=claves&proveedor=${encodeURIComponent(config.proveedor)}`)}
                  >
                    Configurar
                  </button>
                </span>
              ) : null}
            </div>

            <div className={estilos.campo}>
              <span className="rotulo">Modelo</span>
              <SelectIris
                id="selector-modelo-agente"
                ariaLabel="Modelo vigente"
                valor={modoModeloCustom || !modeloEstaEnLista ? "__custom__" : config.modelo}
                opciones={[
                  ...opcionesModelos.map((m) => ({
                    valor: m.id,
                    etiqueta: m.etiqueta,
                    detalle: m.nota || undefined,
                  })),
                  {
                    valor: "__custom__",
                    etiqueta: "Otro modelo (escribir ID personalizado)…",
                  },
                ]}
                onChange={(val) => {
                  if (val === "__custom__") {
                    setModoModeloCustom(true);
                  } else {
                    setModoModeloCustom(false);
                    actualizarConfig({ modelo: val });
                  }
                }}
              />
              {modoModeloCustom || !modeloEstaEnLista ? (
                <input
                  className={estilos.entradaCustom}
                  value={config.modelo}
                  onChange={(e) => actualizarConfig({ modelo: e.target.value })}
                  placeholder="Escribe el ID exacto del modelo…"
                  aria-label="ID personalizado del modelo"
                />
              ) : modeloSeleccionadoInfo?.nota ? (
                <span className={estilos.notaModelo}>{modeloSeleccionadoInfo.nota}</span>
              ) : null}
            </div>
          </div>

          {/* Barra de orden rápida + ejemplos accionables */}
          <div className={estilos.bloqueOrden}>
            <form
              className={estilos.barraOrdenRapida}
              onSubmit={(e) => {
                e.preventDefault();
                if (!ordenManual.trim() || ejecutando) return;
                enviarOrden(ordenManual);
                setOrdenManual("");
              }}
            >
              <input
                ref={inputOrdenRef}
                className={estilos.entradaOrden}
                value={ordenManual}
                onChange={(e) => setOrdenManual(e.target.value)}
                placeholder="O escribe aquí lo que quieres que haga Loto…"
                aria-label="Escribir orden para Loto o nombre de un flujo guardado"
                disabled={ejecutando}
              />
              <button
                type="submit"
                className={estilos.botonEnviarOrden}
                aria-label="Enviar orden a Loto"
                disabled={!ordenManual.trim() || ejecutando}
              >
                Enviar
              </button>
            </form>

            <div className={estilos.chipsEjemplos} aria-label="Ejemplos de órdenes para Loto">
              {ejemplosRapidos.map((ejemplo) => (
                <button
                  key={ejemplo}
                  type="button"
                  className={estilos.chipEjemplo}
                  onClick={() => {
                    setOrdenManual(ejemplo);
                    inputOrdenRef.current?.focus();
                  }}
                >
                  «{ejemplo}»
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ---------- Recuadro de error visible para el usuario (intacto) ---------- */}
        {ultimoError ? (
          <section className={estilos.tarjetaError} role="alert">
            <div className={estilos.errorTextos}>
              <p className="rotulo">Aviso de Loto</p>
              <p className={estilos.errorMensaje}>{ultimoError}</p>
            </div>
            <div className={estilos.errorAcciones}>
              {errorMencionaClave ? (
                <button
                  type="button"
                  className={estilos.botonAlertaAccion}
                  onClick={() => navegar(`/ajustes?tab=claves&proveedor=${encodeURIComponent(config.proveedor)}`)}
                >
                  Configurar claves
                </button>
              ) : null}
              <button
                type="button"
                className={estilos.botonAlertaCerrar}
                onClick={limpiarError}
              >
                Cerrar
              </button>
            </div>
          </section>
        ) : null}

        {/* ---------- Confirmación de seguridad antes de actuar ---------- */}
        {confirmacion ? (
          <section className={estilos.tarjetaConfirmacion} role="alert">
            <div className={estilos.confirmacionTextos}>
              <p className="rotulo">Confirmación antes de actuar</p>
              <p className={estilos.confirmacionTitulo}>
                ¿Deseas permitir que Loto realice esta acción: <strong>{confirmacion.etiqueta}</strong>?
              </p>
            </div>
            <div className={estilos.confirmacionBotones}>
              <Boton variante="acento" compacto onClick={() => responderConfirmacion(true)}>
                Aprobar
              </Boton>
              <Boton variante="contorno" compacto onClick={() => responderConfirmacion(false)}>
                Rechazar
              </Boton>
            </div>
          </section>
        ) : null}

        {/* ---------- Preferencias unificadas (misma prioridad visual y orden lógico) ---------- */}
        <section className={estilos.tarjetaPreferencias}>
          <button
            type="button"
            className={estilos.cabeceraPreferencias}
            aria-expanded={prefsAbiertas}
            aria-controls="panel-preferencias-loto"
            onClick={() => setPrefsAbiertas((prev) => !prev)}
          >
            <div className={estilos.prefResumen}>
              <span className={estilos.prefTitulo}>Preferencias de Loto</span>
              <span className={estilos.prefSubtitulo}>{resumenPreferencias}</span>
            </div>
            <Icon
              nombre="chevronAbajo"
              tamano={15}
              className={[estilos.flechaPref, prefsAbiertas ? estilos.flechaPrefAbierta : ""].join(" ")}
            />
          </button>

          {prefsAbiertas ? (
            <div id="panel-preferencias-loto" className={estilos.cuerpoPreferencias}>
              {/* Grupo 1: Interacción */}
              <div className={estilos.grupoPref}>
                <span className="rotulo">Cómo interactúa contigo</span>

                <label className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <strong className={estilos.filaPrefNombre}>Escuchar tu voz</strong>
                    <span className={estilos.filaPrefDesc}>
                      Recibe tus órdenes hablando y cancela en cualquier momento con Esc.
                    </span>
                  </div>
                  <Interruptor
                    activo={config.lecturaVoz}
                    onChange={(v) => actualizarConfig({ lecturaVoz: v })}
                    etiqueta="Activar lectura de voz"
                    tono="sobrio"
                  />
                </label>

                <label className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <strong className={estilos.filaPrefNombre}>Ver y controlar tu pantalla</strong>
                    <span className={estilos.filaPrefDesc}>
                      Permite observar ventanas, hacer clic, escribir y desplazarse por ti.
                    </span>
                  </div>
                  <Interruptor
                    activo={config.modoSkydive}
                    onChange={(v) => actualizarConfig({ modoSkydive: v })}
                    etiqueta="Activar lectura de pantalla"
                    tono="sobrio"
                  />
                </label>

                <label className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <strong className={estilos.filaPrefNombre}>Responder en voz alta</strong>
                    <span className={estilos.filaPrefDesc}>
                      Te cuenta por parlantes lo que hizo usando la voz elegida en Ajustes.
                    </span>
                  </div>
                  <Interruptor
                    activo={config.hablarRespuesta}
                    onChange={(v) => actualizarConfig({ hablarRespuesta: v })}
                    etiqueta="Responder en voz alta"
                    tono="sobrio"
                  />
                </label>

                <label className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <strong className={estilos.filaPrefNombre}>Preguntar antes de actuar</strong>
                    <span className={estilos.filaPrefDesc}>
                      Pide tu aprobación antes de clics y escrituras (las acciones riesgosas siempre confirman).
                    </span>
                  </div>
                  <Interruptor
                    activo={config.confirmarAcciones}
                    onChange={(v) => actualizarConfig({ confirmarAcciones: v, confirmarConfigurada: true })}
                    etiqueta="Pedir confirmación antes de actuar"
                    tono="sobrio"
                  />
                </label>
              </div>

              {/* Grupo 2: Comodidad y atajos */}
              <div className={estilos.grupoPref}>
                <span className="rotulo">Comodidad y atajos</span>

                <div className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <strong className={estilos.filaPrefNombre}>Tecla rápida global</strong>
                    <span className={estilos.filaPrefDesc}>
                      Enciende o pausa Loto desde cualquier aplicación de Windows.
                    </span>
                  </div>
                  <div className={estilos.prefSelectWrap}>
                    <SelectIris
                      compacto
                      direccion="arriba"
                      ariaLabel="Tecla rápida global de Loto"
                      valor={config.atajoTecla}
                      opciones={ATAJOS_PULSO.map((t) => ({ valor: t, etiqueta: t }))}
                      onChange={(v) => actualizarConfig({ atajoTecla: v })}
                    />
                  </div>
                </div>

                <label className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <strong className={estilos.filaPrefNombre}>Barra superior flotante</strong>
                    <span className={estilos.filaPrefDesc}>
                      Muestra lo que dices y el estado actual en una píldora discreta en la parte superior.
                    </span>
                  </div>
                  <Interruptor
                    activo={config.mostrarBarraFlotante}
                    onChange={(v) =>
                      actualizarConfig({
                        mostrarBarraFlotante: v,
                        ...(v ? { barraFlotanteMinimizada: false } : {}),
                      })
                    }
                    etiqueta="Mostrar barra flotante superior"
                    tono="sobrio"
                  />
                </label>

                <label className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <strong className={estilos.filaPrefNombre}>Encender Loto al abrir Iris</strong>
                    <span className={estilos.filaPrefDesc}>
                      Deja el asistente listo automáticamente cada vez que inicias Iris.
                    </span>
                  </div>
                  <Interruptor
                    activo={config.iniciarLotoSiempre}
                    onChange={(v) => actualizarConfig({ iniciarLotoSiempre: v })}
                    etiqueta="Mantener Loto encendido al abrir Iris"
                    tono="sobrio"
                  />
                </label>
              </div>

              {/* Grupo 3: Avanzado */}
              <div className={estilos.grupoPref}>
                <span className="rotulo">Avanzado</span>

                <label className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <strong className={estilos.filaPrefNombre}>Herramientas conectadas (MCP)</strong>
                    <span className={estilos.filaPrefDesc}>
                      Permite usar tus extensiones y servidores conectados desde Ajustes.
                    </span>
                  </div>
                  <Interruptor
                    activo={config.usarMcp}
                    onChange={(v) => actualizarConfig({ usarMcp: v })}
                    etiqueta="Usar conexiones MCP"
                    tono="sobrio"
                  />
                </label>

                <label className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <strong className={estilos.filaPrefNombre}>Evitar bucles y pasos repetidos</strong>
                    <span className={estilos.filaPrefDesc}>
                      Mantiene un grafo compacto de avances y frena si repite clics o menús sin efecto.
                    </span>
                  </div>
                  <Interruptor
                    activo={config.antiBucle}
                    onChange={(v) => actualizarConfig({ antiBucle: v })}
                    etiqueta="Evitar bucles y pasos repetidos"
                    tono="sobrio"
                  />
                </label>

                <div className={estilos.filaPref}>
                  <div className={estilos.filaPrefTextos}>
                    <span className={estilos.filaPrefTituloInfo}>
                      <strong className={estilos.filaPrefNombre}>Límite de pasos por tarea</strong>
                      <span className={estilos.tooltipWrap}>
                        <button
                          type="button"
                          className={estilos.botonInfo}
                          aria-label="Información sobre máximo de pasos"
                          aria-describedby="tooltip-max-pasos"
                        >
                          <Icon nombre="info" tamano={14} />
                        </button>
                        <span id="tooltip-max-pasos" role="tooltip" className={estilos.tooltipCaja}>
                          <strong>Acciones seguidas por orden</strong>
                          <span>
                            Cantidad máxima de acciones (abrir apps, hacer clic, escribir o consultar) que Loto puede encadenar en una misma tarea antes de detenerse.
                          </span>
                        </span>
                      </span>
                    </span>
                    <span className={estilos.filaPrefDesc}>
                      Evita que una tarea se extienda más de lo necesario.
                    </span>
                  </div>
                  <div className={estilos.prefSelectWrap}>
                    <SelectIris
                      compacto
                      direccion="arriba"
                      ariaLabel="Número máximo de pasos por tarea"
                      valor={String(config.maxPasos)}
                      opciones={[4, 6, 8, 12, 16, 20, 30].map((n) => ({
                        valor: String(n),
                        etiqueta: n === 8 ? "8 (recomendado)" : `${n} pasos`,
                      }))}
                      onChange={(v) =>
                        actualizarConfig({ maxPasos: Math.max(1, Math.min(30, Number(v) || 8)) })
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </section>

        <p className={estilos.notaContexto}>
          El contexto se limpia solo tras unos minutos o cuando dices{" "}
          <strong>«borra todo el contexto»</strong>.
          {flujosGuardados.length > 0
            ? ` También puedes pedirle ejecutar cualquiera de tus ${flujosGuardados.length} flujo(s) guardados.`
            : ""}
        </p>
        </div>
      </div>
    </div>
  );
}
