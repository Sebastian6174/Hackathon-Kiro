// Pantalla «Loto»: asistente por voz y pantalla, modelos vigentes y ejecución directa de flujos guardados.
import { useEffect, useMemo, useState } from "react";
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
  const [cantidadFlujos, setCantidadFlujos] = useState(() => listarFlujosGuardados().length);

  useEffect(() => {
    void recargarProveedores();
    setCantidadFlujos(listarFlujosGuardados().length);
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

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="Asistente por voz y pantalla"
        titulo="Loto"
        acciones={
          <Boton
            variante="contorno"
            compacto
            icono="ajustes"
            onClick={() => navegar("/ajustes?tab=claves")}
          >
            {claveLista ? "Configuración" : "Configurar clave API"}
          </Boton>
        }
      />

      <div className={estilos.contenedorSimple}>
        {/* ---------- Tarjeta principal: activar Loto, pantalla, voz y tecla global ---------- */}
        <section className={[estilos.tarjetaPulso, activo ? estilos.tarjetaPulsoActiva : ""].join(" ")}>
          <div className={estilos.pulsoCabecera}>
            <div className={estilos.pulsoEstadoInfo} aria-live="polite">
              <span className="rotulo">Estado de Loto</span>
              <h2 className={estilos.pulsoTitulo}>
                {ejecutando
                  ? detalleFase || "Pensando…"
                  : activo
                    ? "Loto activo · Escuchando"
                    : "Loto en reposo"}
              </h2>
              <p className={estilos.pulsoSub}>
                {activo
                  ? `Funciona desde cualquier pantalla de Iris o de Windows. Pulsa ${config.atajoTecla} para pausar.`
                  : `Actívalo aquí o pulsa ${config.atajoTecla} desde cualquier página o ventana de Windows.`}
              </p>
            </div>

            <div className={estilos.pulsoAcciones}>
              {activo || ejecutando ? (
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
              <button
                type="button"
                className={[estilos.botonPulso, activo ? estilos.botonPulsoActivo : ""].join(" ")}
                aria-pressed={activo}
                aria-label={
                  activo
                    ? "Desactivar Loto: detiene la escucha de voz y lectura de pantalla"
                    : "Activar Loto: comienza a escuchar tus órdenes por voz y pantalla"
                }
                onClick={alternarPulso}
              >
                {activo ? "Desactivar Loto" : "Activar Loto"}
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
          </div>

          <div className={estilos.controlesClaros}>
            <label className={estilos.controlCard}>
              <div>
                <strong className={estilos.controlNombre}>Lectura de pantalla</strong>
                <span className={estilos.controlDesc}>Ve tu pantalla y ejecuta clics, escritura o desplazamiento</span>
              </div>
              <Interruptor
                activo={config.modoSkydive}
                onChange={(v) => actualizarConfig({ modoSkydive: v })}
                etiqueta="Activar lectura de pantalla"
                tono="sobrio"
              />
            </label>

            <label className={estilos.controlCard}>
              <div>
                <strong className={estilos.controlNombre}>Lectura de voz</strong>
                <span className={estilos.controlDesc}>Escucha tus órdenes sin internet y responde al instante</span>
              </div>
              <Interruptor
                activo={config.lecturaVoz}
                onChange={(v) => actualizarConfig({ lecturaVoz: v })}
                etiqueta="Activar lectura de voz"
                tono="sobrio"
              />
            </label>

            <div className={[estilos.controlCard, estilos.controlCardColumna].join(" ")}>
              <div>
                <strong className={estilos.controlNombre}>Tecla rápida global</strong>
                <span className={estilos.controlDesc}>Enciende o pausa Loto desde cualquier app</span>
              </div>
              <SelectIris
                compacto
                ariaLabel="Tecla rápida global de Loto"
                valor={config.atajoTecla}
                opciones={ATAJOS_PULSO.map((t) => ({ valor: t, etiqueta: t }))}
                onChange={(v) => actualizarConfig({ atajoTecla: v })}
              />
            </div>
          </div>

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
              className={estilos.entradaOrden}
              value={ordenManual}
              onChange={(e) => setOrdenManual(e.target.value)}
              placeholder="Escribe una orden o el nombre de uno de tus Flujos y pulsa Enter…"
              aria-label="Escribir orden para Loto o nombre de un flujo guardado"
              disabled={ejecutando}
            />
            <Boton
              variante="acento"
              compacto
              type="submit"
              aria-label="Enviar orden a Loto"
              disabled={!ordenManual.trim() || ejecutando}
            >
              Enviar
            </Boton>
          </form>

          <p className={estilos.notaContexto}>
            El contexto se limpia automáticamente tras unos minutos de inactividad o cuando dices{" "}
            <strong>«borra todo el contexto»</strong>.{" "}
            {cantidadFlujos > 0
              ? `También puedes pedirle ejecutar cualquiera de tus ${cantidadFlujos} flujos guardados sin asociarlos a un gesto.`
              : "También puedes crear Flujos y pedirle a Loto que los ejecute directamente por voz."}
          </p>
        </section>

        {/* ---------- Error visible en pantalla ---------- */}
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
                  onClick={() => navegar("/ajustes?tab=claves")}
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

        {/* ---------- Confirmación de seguridad con mensaje amigable ---------- */}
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

        {/* ---------- Configuración de modelo y opciones ---------- */}
        <section className={estilos.tarjetaConfig}>
          <div className={estilos.gridModelo}>
            <div className={estilos.campo}>
              <span className="rotulo">Proveedor</span>
              <SelectIris
                direccion="arriba"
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
                    onClick={() => navegar("/ajustes?tab=claves")}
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
                direccion="arriba"
                ariaLabel="Modelo vigente"
                valor={modoModeloCustom || !modeloEstaEnLista ? "__custom__" : config.modelo}
                opciones={[
                  ...opcionesModelos.map((m) => ({
                    valor: m.id,
                    etiqueta: m.etiqueta !== m.id ? `${m.etiqueta} (${m.id})` : m.etiqueta,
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

          <div className={estilos.togglesFila}>
            <label className={estilos.toggleItem}>
              <Interruptor
                activo={config.confirmarAcciones}
                onChange={(v) => actualizarConfig({ confirmarAcciones: v, confirmarConfigurada: true })}
                etiqueta="Pedir confirmación antes de actuar"
                tono="sobrio"
              />
              <span>Pedir confirmación antes de actuar</span>
            </label>
            <label className={estilos.toggleItem}>
              <Interruptor
                activo={config.hablarRespuesta}
                onChange={(v) => actualizarConfig({ hablarRespuesta: v })}
                etiqueta="Responder en voz alta"
                tono="sobrio"
              />
              <span>Responder en voz alta</span>
            </label>
            <label className={estilos.toggleItem}>
              <Interruptor
                activo={config.iniciarLotoSiempre}
                onChange={(v) => actualizarConfig({ iniciarLotoSiempre: v })}
                etiqueta="Mantener Loto encendido al abrir Iris"
                tono="sobrio"
              />
              <span>Encender Loto al abrir Iris</span>
            </label>
            <label className={estilos.toggleItem}>
              <Interruptor
                activo={config.usarMcp}
                onChange={(v) => actualizarConfig({ usarMcp: v })}
                etiqueta="Usar conexiones MCP"
                tono="sobrio"
              />
              <span>Usar conexiones MCP</span>
            </label>
            <label className={estilos.toggleItem}>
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
              <span>Barra superior</span>
            </label>

            <div className={estilos.pasosControl}>
              <span className={estilos.pasosEtiqueta}>
                <span>Máx. pasos</span>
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
              <SelectIris
                compacto
                direccion="arriba"
                className={estilos.selectPasosWrap}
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
        </section>
      </div>
    </div>
  );
}
