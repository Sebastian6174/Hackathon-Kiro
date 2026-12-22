// Pantalla «Pulso · MCP»:
// - Pestaña 1 (Pulso): activación limpia de lectura de pantalla + lectura de voz + atajo global de tecla + modelo vigente.
// - Pestaña 2 (Servidores MCP): conexión de servidores locales (stdio) y remotos (HTTP) + prueba en vivo.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  descubrirHerramientasMcp,
  descubrirModelosAgente,
  ejecutarHerramientaMcp,
  eliminarServidorMcp,
  guardarServidorMcp,
  listarProveedoresAgente,
  listarServidoresMcp,
  type ModeloAgenteOpcion,
  type ProveedorAgenteId,
  type ProveedorAgenteInfo,
  type ServidorMcpApi,
} from "../api/client";
import { Icon } from "../components/icons/Icon";
import { PageHeader } from "../components/layout/PageHeader";
import { Boton } from "../components/ui/Boton";
import { Interruptor } from "../components/ui/Interruptor";
import { CATALOGO_MODELOS_RESPALDO } from "../lib/agenteConfig";
import { parsearCabecerasApi } from "../lib/escritorio";
import { useAppState } from "../state/AppState";
import { usePulso } from "../state/PulsoContext";
import { PulsoPildora } from "./PulsoHud";
import estilos from "./Agente.module.css";

const ATAJOS_PULSO = [
  "Ctrl + Alt + P",
  "Ctrl + Shift + Space",
  "Alt + Space",
  "Ctrl + Alt + Space",
  "Ctrl + Shift + P",
];

const PLANTILLAS_MCP: Array<{
  etiqueta: string;
  nombre: string;
  transporte: "stdio" | "http";
  comando: string;
  argumentos: string;
  url: string;
}> = [
  {
    etiqueta: "Archivos locales",
    nombre: "Archivos",
    transporte: "stdio",
    comando: "npx",
    argumentos: "-y @modelcontextprotocol/server-filesystem C:\\Users",
    url: "",
  },
  {
    etiqueta: "Playwright (navegador)",
    nombre: "Playwright",
    transporte: "stdio",
    comando: "npx",
    argumentos: "-y @playwright/mcp@latest",
    url: "",
  },
  {
    etiqueta: "Fetch web",
    nombre: "Fetch",
    transporte: "stdio",
    comando: "uvx",
    argumentos: "mcp-server-fetch",
    url: "",
  },
  {
    etiqueta: "Servidor HTTP remoto",
    nombre: "MCP Remoto",
    transporte: "http",
    comando: "",
    argumentos: "",
    url: "http://127.0.0.1:3000/mcp",
  },
];

function dividirArgumentos(texto: string): string[] {
  const resultado: string[] = [];
  const regex = /"([^"]+)"|'([^']+)'|(\S+)/g;
  let match: RegExpExecArray | null = regex.exec(texto);
  while (match !== null) {
    resultado.push(match[1] ?? match[2] ?? match[3] ?? "");
    match = regex.exec(texto);
  }
  return resultado;
}

export function Agente() {
  const { avisar } = useAppState();
  const {
    config,
    actualizarConfig,
    activo,
    fase,
    detalleFase,
    textoUsuario,
    ejecutando,
    conversacion,
    limpiarConversacion,
    confirmacion,
    ultimoError,
    limpiarError,
    alternarPulso,
    enviarOrden,
    pararEjecucion,
    responderConfirmacion,
  } = usePulso();

  const [pestana, setPestana] = useState<"pulso" | "mcp">("pulso");
  const [proveedores, setProveedores] = useState<ProveedorAgenteInfo[]>([]);
  const [modelosVivos, setModelosVivos] = useState<Partial<Record<ProveedorAgenteId, ModeloAgenteOpcion[]>>>({});
  const [cargandoModelos, setCargandoModelos] = useState(false);
  const [modoModeloCustom, setModoModeloCustom] = useState(false);
  const [servidores, setServidores] = useState<ServidorMcpApi[]>([]);
  const [cargandoMcp, setCargandoMcp] = useState(false);
  const [ordenManual, setOrdenManual] = useState("");
  const finContextoRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    finContextoRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [conversacion.length, ejecutando]);

  // Estado formulario nuevo servidor MCP
  const [mcpNombre, setMcpNombre] = useState("");
  const [mcpTransporte, setMcpTransporte] = useState<"stdio" | "http">("stdio");
  const [mcpComando, setMcpComando] = useState("npx");
  const [mcpArgs, setMcpArgs] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpCabeceras, setMcpCabeceras] = useState("");
  const [guardandoMcp, setGuardandoMcp] = useState(false);
  const [descubriendoId, setDescubriendoId] = useState<string | null>(null);

  // Prueba directa de herramienta MCP
  const [pruebaTool, setPruebaTool] = useState<{ servidorId: string; herramienta: string } | null>(null);
  const [pruebaArgs, setPruebaArgs] = useState("{}");
  const [pruebaResultado, setPruebaResultado] = useState("");
  const [probandoTool, setProbandoTool] = useState(false);

  const recargarDatos = useCallback(async () => {
    setCargandoMcp(true);
    try {
      const [provs, srvs] = await Promise.all([listarProveedoresAgente(), listarServidoresMcp()]);
      setProveedores(provs);
      setServidores(srvs);
    } catch {
      /* backend iniciando */
    } finally {
      setCargandoMcp(false);
    }
  }, []);

  useEffect(() => {
    void recargarDatos();
  }, [recargarDatos]);

  const proveedorActual = useMemo(
    () => proveedores.find((p) => p.id === config.proveedor) ?? null,
    [proveedores, config.proveedor],
  );

  const opcionesModelos = useMemo<ModeloAgenteOpcion[]>(() => {
    const vivos = modelosVivos[config.proveedor];
    if (vivos && vivos.length > 0) return vivos;
    if (proveedorActual?.modelos_detalle && proveedorActual.modelos_detalle.length > 0) {
      return proveedorActual.modelos_detalle;
    }
    if (proveedorActual?.modelos && proveedorActual.modelos.length > 0) {
      return proveedorActual.modelos.map((id) => ({ id, etiqueta: id, nota: "" }));
    }
    return CATALOGO_MODELOS_RESPALDO[config.proveedor];
  }, [modelosVivos, config.proveedor, proveedorActual]);

  const modeloEstaEnLista = useMemo(
    () => opcionesModelos.some((m) => m.id === config.modelo),
    [opcionesModelos, config.modelo],
  );
  const modeloSeleccionadoInfo = useMemo(
    () => opcionesModelos.find((m) => m.id === config.modelo) ?? null,
    [opcionesModelos, config.modelo],
  );

  const cambiarProveedor = (nuevo: ProveedorAgenteId) => {
    const info = proveedores.find((p) => p.id === nuevo);
    const defecto = info?.defecto ?? CATALOGO_MODELOS_RESPALDO[nuevo][0]?.id ?? config.modelo;
    setModoModeloCustom(false);
    actualizarConfig({ proveedor: nuevo, modelo: defecto });
  };

  const cambiarApiKey = (valor: string) => {
    actualizarConfig({ apiKeys: { ...config.apiKeys, [config.proveedor]: valor } });
  };

  const refrescarModelosProveedor = async () => {
    setCargandoModelos(true);
    try {
      const res = await descubrirModelosAgente(
        config.proveedor,
        config.apiKeys[config.proveedor] ?? "",
        config.ollamaUrl,
      );
      if (res.modelos.length > 0) {
        setModelosVivos((prev) => ({ ...prev, [config.proveedor]: res.modelos }));
      }
      avisar(res.aviso);
    } catch (e) {
      avisar(e instanceof Error ? e.message : "No se pudo consultar la lista de modelos.");
    } finally {
      setCargandoModelos(false);
    }
  };

  const guardarNuevoMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mcpNombre.trim()) {
      avisar("Escribe un nombre para el servidor MCP.");
      return;
    }
    if (mcpTransporte === "stdio" && !mcpComando.trim()) {
      avisar("Indica el comando local (por ejemplo npx o uvx).");
      return;
    }
    if (mcpTransporte === "http" && !mcpUrl.trim()) {
      avisar("Indica la URL del servidor MCP.");
      return;
    }
    setGuardandoMcp(true);
    try {
      const guardado = await guardarServidorMcp({
        nombre: mcpNombre.trim(),
        transporte: mcpTransporte,
        activo: true,
        comando: mcpTransporte === "stdio" ? mcpComando.trim() : "",
        argumentos: mcpTransporte === "stdio" ? dividirArgumentos(mcpArgs) : [],
        url: mcpTransporte === "http" ? mcpUrl.trim() : "",
        cabeceras: mcpTransporte === "http" ? parsearCabecerasApi(mcpCabeceras) : {},
      });
      setServidores((prev) => [...prev.filter((s) => s.id !== guardado.id), guardado]);
      setMcpNombre("");
      setMcpArgs("");
      setMcpUrl("");
      setMcpCabeceras("");
      avisar(`Servidor MCP «${guardado.nombre}» guardado. Pulsa «Descubrir» para cargar sus herramientas.`);
    } catch (err) {
      avisar(err instanceof Error ? err.message : "No se pudo guardar el servidor MCP.");
    } finally {
      setGuardandoMcp(false);
    }
  };

  const descubrirTools = async (srv: ServidorMcpApi) => {
    setDescubriendoId(srv.id);
    try {
      const tools = await descubrirHerramientasMcp(srv.id);
      setServidores((prev) => prev.map((s) => (s.id === srv.id ? { ...s, herramientas: tools } : s)));
      avisar(`«${srv.nombre}»: ${tools.length} herramientas descubiertas.`);
    } catch (e) {
      avisar(e instanceof Error ? e.message : `No se pudo conectar con «${srv.nombre}».`);
    } finally {
      setDescubriendoId(null);
    }
  };

  const borrarServidor = async (srv: ServidorMcpApi) => {
    try {
      await eliminarServidorMcp(srv.id);
      setServidores((prev) => prev.filter((s) => s.id !== srv.id));
      avisar(`Servidor MCP «${srv.nombre}» eliminado.`);
    } catch (e) {
      avisar(e instanceof Error ? e.message : "No se pudo eliminar el servidor MCP.");
    }
  };

  const alternarServidorActivo = async (srv: ServidorMcpApi, estadoActivo: boolean) => {
    try {
      const act = await guardarServidorMcp({ ...srv, activo: estadoActivo });
      setServidores((prev) => prev.map((s) => (s.id === srv.id ? { ...act, herramientas: srv.herramientas } : s)));
    } catch {
      /* ignorar */
    }
  };

  const correrPruebaTool = async () => {
    if (!pruebaTool) return;
    setProbandoTool(true);
    setPruebaResultado("");
    try {
      const args = pruebaArgs.trim() ? (JSON.parse(pruebaArgs) as Record<string, unknown>) : {};
      const res = await ejecutarHerramientaMcp(pruebaTool.servidorId, pruebaTool.herramienta, args);
      setPruebaResultado(res.texto);
    } catch (e) {
      setPruebaResultado(e instanceof Error ? e.message : "Error probando herramienta MCP.");
    } finally {
      setProbandoTool(false);
    }
  };

  return (
    <div className={estilos.pagina}>
      <PageHeader
        rotulo="Control por Voz y Pantalla · MCP"
        titulo="Loto"
        acciones={
          <div className={estilos.tabs} role="tablist" aria-label="Secciones de Loto">
            <button
              type="button"
              role="tab"
              aria-selected={pestana === "pulso"}
              className={[estilos.tab, pestana === "pulso" ? estilos.tabActiva : ""].join(" ")}
              onClick={() => setPestana("pulso")}
            >
              <Icon nombre="rayo" tamano={15} />
              Loto
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={pestana === "mcp"}
              className={[estilos.tab, pestana === "mcp" ? estilos.tabActiva : ""].join(" ")}
              onClick={() => setPestana("mcp")}
            >
              <Icon nombre="cuadricula" tamano={15} />
              Servidores MCP ({servidores.length})
            </button>
          </div>
        }
      />

      {pestana === "pulso" ? (
        <div className={estilos.contenedorSimple}>
          {/* ---------- Tarjeta principal: activar Pulso, pantalla, voz y tecla ---------- */}
          <section className={[estilos.tarjetaPulso, activo ? estilos.tarjetaPulsoActiva : ""].join(" ")}>
            <div className={estilos.pulsoCabecera}>
              <div className={estilos.pulsoEstadoInfo}>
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
                    ? `Aparece la onda flotante arriba de tu pantalla. Pulsa ${config.atajoTecla} para desactivar.`
                    : `Actívalo aquí o con ${config.atajoTecla} desde cualquier ventana de Windows.`}
                </p>
              </div>

              <div className={estilos.pulsoAcciones}>
                {activo || ejecutando ? (
                  <PulsoPildora fase={fase} detalle={detalleFase} textoUsuario={textoUsuario} onClick={alternarPulso} />
                ) : null}
                <button
                  type="button"
                  className={[estilos.botonPulso, activo ? estilos.botonPulsoActivo : ""].join(" ")}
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
                  <span className={estilos.controlDesc}>Ve tu pantalla y ejecuta clics, escritura o scroll</span>
                </div>
                <Interruptor
                  activo={config.modoSkydive}
                  onChange={(v) => actualizarConfig({ modoSkydive: v })}
                  etiqueta="Activar lectura de pantalla"
                />
              </label>

              <label className={estilos.controlCard}>
                <div>
                  <strong className={estilos.controlNombre}>Lectura de voz</strong>
                  <span className={estilos.controlDesc}>Escucha tus órdenes offline y responde al instante</span>
                </div>
                <Interruptor
                  activo={config.lecturaVoz}
                  onChange={(v) => actualizarConfig({ lecturaVoz: v })}
                  etiqueta="Activar lectura de voz"
                />
              </label>

              <div className={estilos.controlCard}>
                <div>
                  <strong className={estilos.controlNombre}>Tecla rápida global</strong>
                  <span className={estilos.controlDesc}>Activa o desactiva Loto desde cualquier app</span>
                </div>
                <select
                  className={estilos.selectTecla}
                  value={config.atajoTecla}
                  onChange={(e) => actualizarConfig({ atajoTecla: e.target.value })}
                  aria-label="Tecla rápida global de Loto"
                >
                  {ATAJOS_PULSO.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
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
                placeholder="También puedes escribir una orden rápida y pulsar Enter…"
                disabled={ejecutando}
              />
              <Boton variante="acento" compacto type="submit" disabled={!ordenManual.trim() || ejecutando}>
                Enviar
              </Boton>
            </form>

            {/* ---------- Ventana compacta de contexto conversacional ---------- */}
            <div className={estilos.ventanaContexto}>
              <div className={estilos.contextoCabecera}>
                <span className="rotulo">
                  Contexto de conversación · {Math.ceil(conversacion.length / 2)}/6 tareas
                </span>
                {conversacion.length > 0 ? (
                  <button
                    type="button"
                    className={estilos.botonRefrescar}
                    onClick={limpiarConversacion}
                    title="Olvidar tareas anteriores y empezar un tema nuevo"
                  >
                    Nuevo contexto
                  </button>
                ) : null}
              </div>
              {conversacion.length === 0 ? (
                <p className={estilos.contextoVacio}>
                  Loto recuerda tus últimas 6 tareas aquí para que puedas pedir cambios seguidos (ej.: «ahora agrégale otro botón» o «cámbiale el color»).
                </p>
              ) : (
                <div className={estilos.contextoLista}>
                  {conversacion.map((t) => (
                    <div
                      key={t.id}
                      className={[
                        estilos.burbuja,
                        t.rol === "user" ? estilos.burbujaUsuario : estilos.burbujaLoto,
                      ].join(" ")}
                    >
                      <span className={estilos.burbujaMeta}>
                        {t.rol === "user" ? "Tú" : "Loto"} · {t.hora}
                      </span>
                      <p className={estilos.burbujaTexto}>{t.texto}</p>
                    </div>
                  ))}
                  {ejecutando ? (
                    <div className={[estilos.burbuja, estilos.burbujaLoto, estilos.burbujaPensando].join(" ")}>
                      <span className={estilos.burbujaMeta}>Loto</span>
                      <p className={estilos.burbujaTexto}>{detalleFase || "Pensando…"}</p>
                    </div>
                  ) : null}
                  <div ref={finContextoRef} />
                </div>
              )}
            </div>
          </section>

          {/* ---------- Error del modelo visible en pantalla ---------- */}
          {ultimoError ? (
            <section className={estilos.tarjetaError} role="alert">
              <div className={estilos.errorTextos}>
                <p className="rotulo">Error del modelo · Loto</p>
                <p className={estilos.errorMensaje}>{ultimoError}</p>
              </div>
              <Boton variante="fantasma" compacto onClick={limpiarError}>
                Cerrar
              </Boton>
            </section>
          ) : null}

          {/* ---------- Confirmación de seguridad en vivo ---------- */}
          {confirmacion ? (
            <section className={estilos.tarjetaConfirmacion} role="alert">
              <div className={estilos.confirmacionTextos}>
                <p className="rotulo">Confirmación de seguridad · Loto</p>
                <p className={estilos.confirmacionTitulo}>
                  ¿Permitir <code>{confirmacion.nombre}</code>?
                </p>
                <pre className={estilos.codigoJson}>
                  {JSON.stringify(confirmacion.argumentos, null, 2)}
                </pre>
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

          {/* ---------- Configuración de modelo ---------- */}
          <section className={estilos.tarjetaConfig}>
            <div className={estilos.gridModelo}>
              <label className={estilos.campo}>
                <span className="rotulo">Proveedor</span>
                <select
                  className={estilos.select}
                  value={config.proveedor}
                  onChange={(e) => cambiarProveedor(e.target.value as ProveedorAgenteId)}
                >
                  {(proveedores.length > 0
                    ? proveedores
                    : [
                        { id: "gemini" as const, nombre: "Google Gemini" },
                        { id: "claude" as const, nombre: "Anthropic Claude" },
                        { id: "openai" as const, nombre: "OpenAI" },
                        { id: "openrouter" as const, nombre: "OpenRouter" },
                        { id: "ollama" as const, nombre: "Ollama (local)" },
                      ]
                  ).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </label>

              <div className={estilos.campo}>
                <div className={estilos.campoCabecera}>
                  <label className="rotulo" htmlFor="selector-modelo-agente">
                    Modelo vigente
                  </label>
                  <button
                    type="button"
                    className={estilos.botonRefrescar}
                    onClick={() => void refrescarModelosProveedor()}
                    disabled={cargandoModelos}
                    title="Consultar en vivo los modelos más recientes de tu cuenta o de Ollama"
                  >
                    {cargandoModelos ? "Consultando…" : "Actualizar API"}
                  </button>
                </div>
                <select
                  id="selector-modelo-agente"
                  className={estilos.select}
                  value={modoModeloCustom || !modeloEstaEnLista ? "__custom__" : config.modelo}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "__custom__") {
                      setModoModeloCustom(true);
                    } else {
                      setModoModeloCustom(false);
                      actualizarConfig({ modelo: val });
                    }
                  }}
                >
                  {opcionesModelos.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.etiqueta}
                      {m.etiqueta !== m.id ? ` (${m.id})` : ""}
                      {m.nota ? ` — ${m.nota}` : ""}
                    </option>
                  ))}
                  <option value="__custom__">Otro modelo (escribir ID personalizado)…</option>
                </select>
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

              {config.proveedor === "ollama" ? (
                <label className={estilos.campo}>
                  <span className="rotulo">URL local de Ollama</span>
                  <input
                    className={estilos.entrada}
                    value={config.ollamaUrl}
                    onChange={(e) => actualizarConfig({ ollamaUrl: e.target.value })}
                    placeholder="http://127.0.0.1:11434"
                  />
                </label>
              ) : (
                <label className={estilos.campo}>
                  <span className="rotulo">
                    API Key{" "}
                    {proveedorActual?.tiene_clave_env ? (
                      <span className={estilos.badgeEnv}>en .env</span>
                    ) : null}
                  </span>
                  <input
                    type="password"
                    className={estilos.entrada}
                    value={config.apiKeys[config.proveedor] ?? ""}
                    onChange={(e) => cambiarApiKey(e.target.value)}
                    placeholder={
                      proveedorActual?.tiene_clave_env
                        ? "Usando clave de .env (opcional sobreescribir)"
                        : `Pega tu API Key de ${proveedorActual?.nombre ?? config.proveedor}`
                    }
                  />
                </label>
              )}
            </div>

            <div className={estilos.togglesFila}>
              <label className={estilos.toggleItem}>
                <Interruptor
                  activo={config.confirmarAcciones}
                  onChange={(v) => actualizarConfig({ confirmarAcciones: v, confirmarConfigurada: true })}
                  etiqueta="Pedir confirmación antes de actuar"
                />
                <span>Pedir confirmación antes de actuar</span>
              </label>
              <label className={estilos.toggleItem}>
                <Interruptor
                  activo={config.hablarRespuesta}
                  onChange={(v) => actualizarConfig({ hablarRespuesta: v })}
                  etiqueta="Responder en voz alta"
                />
                <span>Responder en voz alta</span>
              </label>
              <label className={estilos.toggleItem}>
                <Interruptor
                  activo={config.usarMcp}
                  onChange={(v) => actualizarConfig({ usarMcp: v })}
                  etiqueta="Usar herramientas MCP"
                />
                <span>Usar herramientas MCP</span>
              </label>
              <label className={estilos.pasosControl}>
                <span>Máx. pasos</span>
                <select
                  className={estilos.selectPasos}
                  value={config.maxPasos}
                  onChange={(e) => actualizarConfig({ maxPasos: Math.max(1, Math.min(30, Number(e.target.value) || 8)) })}
                  aria-label="Número máximo de pasos por tarea"
                >
                  {[4, 6, 8, 12, 16, 20, 30].map((n) => (
                    <option key={n} value={n}>
                      {n === 8 ? "8 (recomendado)" : `${n} pasos`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
        </div>
      ) : (
        /* ---------- Pestaña 2: Gestor de Servidores MCP ---------- */
        <div className={estilos.layoutMcp}>
          <form className={estilos.tarjetaConfig} onSubmit={(e) => void guardarNuevoMcp(e)}>
            <div className={estilos.mcpCabecera}>
              <div>
                <p className="rotulo">Conectar nuevo servidor</p>
                <h2 className={estilos.subtitulo}>Servidores MCP (local stdio o remoto HTTP)</h2>
              </div>
            </div>

            <div className={estilos.sugerencias}>
              {PLANTILLAS_MCP.map((pl) => (
                <button
                  key={pl.etiqueta}
                  type="button"
                  className={estilos.sugerenciaChip}
                  onClick={() => {
                    setMcpNombre(pl.nombre);
                    setMcpTransporte(pl.transporte);
                    setMcpComando(pl.comando);
                    setMcpArgs(pl.argumentos);
                    setMcpUrl(pl.url);
                  }}
                >
                  + {pl.etiqueta}
                </button>
              ))}
            </div>

            <div className={estilos.gridMcpForm}>
              <label className={estilos.campo}>
                <span className="rotulo">Nombre</span>
                <input
                  className={estilos.entrada}
                  value={mcpNombre}
                  onChange={(e) => setMcpNombre(e.target.value)}
                  placeholder="Ej.: Archivos, GitHub, Playwright…"
                />
              </label>

              <label className={estilos.campo}>
                <span className="rotulo">Transporte</span>
                <select
                  className={estilos.select}
                  value={mcpTransporte}
                  onChange={(e) => setMcpTransporte(e.target.value as "stdio" | "http")}
                >
                  <option value="stdio">Local (stdio · npx / uvx / python)</option>
                  <option value="http">Remoto (Streamable HTTP / SSE)</option>
                </select>
              </label>

              {mcpTransporte === "stdio" ? (
                <>
                  <label className={estilos.campo}>
                    <span className="rotulo">Comando</span>
                    <input
                      className={estilos.entrada}
                      value={mcpComando}
                      onChange={(e) => setMcpComando(e.target.value)}
                      placeholder="npx, uvx, python…"
                    />
                  </label>
                  <label className={estilos.campo}>
                    <span className="rotulo">Argumentos</span>
                    <input
                      className={estilos.entrada}
                      value={mcpArgs}
                      onChange={(e) => setMcpArgs(e.target.value)}
                      placeholder="-y @modelcontextprotocol/server-filesystem C:\Users"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className={estilos.campo}>
                    <span className="rotulo">URL del servidor MCP</span>
                    <input
                      className={estilos.entrada}
                      value={mcpUrl}
                      onChange={(e) => setMcpUrl(e.target.value)}
                      placeholder="https://mi-servidor.com/mcp"
                    />
                  </label>
                  <label className={estilos.campo}>
                    <span className="rotulo">Cabeceras (opcional)</span>
                    <input
                      className={estilos.entrada}
                      value={mcpCabeceras}
                      onChange={(e) => setMcpCabeceras(e.target.value)}
                      placeholder="Authorization: Bearer tu_token"
                    />
                  </label>
                </>
              )}
            </div>

            <div className={estilos.ordenPie}>
              <span className={estilos.notaLateral}>
                Las herramientas descubiertas quedan disponibles automáticamente en <strong>Flujos</strong> y en <strong>Loto</strong>.
              </span>
              <Boton variante="acento" compacto type="submit" disabled={guardandoMcp}>
                {guardandoMcp ? "Guardando…" : "Guardar servidor MCP"}
              </Boton>
            </div>
          </form>

          <section className={estilos.listaServidores}>
            {cargandoMcp && servidores.length === 0 ? (
              <p className={estilos.notaLateral}>Cargando servidores MCP…</p>
            ) : servidores.length === 0 ? (
              <div className={estilos.vacio}>
                <p className={estilos.vacioTitulo}>Aún no tienes servidores MCP conectados</p>
                <p className={estilos.vacioSub}>
                  Usa cualquiera de las plantillas de arriba para conectar archivos locales, navegador Playwright o tu propio servidor HTTP.
                </p>
              </div>
            ) : (
              servidores.map((srv) => (
                <article key={srv.id} className={estilos.tarjetaServidor}>
                  <div className={estilos.servidorCabecera}>
                    <div>
                      <h3 className={estilos.servidorNombre}>{srv.nombre}</h3>
                      <p className={estilos.servidorMeta}>
                        {srv.transporte === "stdio"
                          ? `${srv.comando} ${srv.argumentos.join(" ")}`
                          : srv.url}
                      </p>
                    </div>
                    <div className={estilos.servidorAcciones}>
                      <Interruptor
                        activo={srv.activo}
                        onChange={(v) => void alternarServidorActivo(srv, v)}
                        etiqueta={`Activar servidor ${srv.nombre}`}
                      />
                      <Boton
                        variante="contorno"
                        compacto
                        onClick={() => void descubrirTools(srv)}
                        disabled={descubriendoId === srv.id}
                      >
                        {descubriendoId === srv.id ? "Conectando…" : "Descubrir herramientas"}
                      </Boton>
                      <Boton variante="fantasma" compacto onClick={() => void borrarServidor(srv)}>
                        Eliminar
                      </Boton>
                    </div>
                  </div>

                  {srv.herramientas.length > 0 ? (
                    <div className={estilos.toolsGrid}>
                      {srv.herramientas.map((t) => (
                        <button
                          key={t.nombre}
                          type="button"
                          className={estilos.toolChip}
                          title={t.descripcion || t.nombre}
                          onClick={() => {
                            setPruebaTool({ servidorId: srv.id, herramienta: t.nombre });
                            setPruebaArgs("{}");
                            setPruebaResultado("");
                          }}
                        >
                          <code>{t.nombre}</code>
                          {t.descripcion ? <span>{t.descripcion}</span> : null}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className={estilos.notaLateral}>
                      Sin herramientas descubiertas todavía. Pulsa <strong>Descubrir herramientas</strong>.
                    </p>
                  )}
                </article>
              ))
            )}
          </section>

          {pruebaTool ? (
            <section className={estilos.tarjetaConfig}>
              <div className={estilos.servidorCabecera}>
                <div>
                  <p className="rotulo">Probar herramienta MCP</p>
                  <h3 className={estilos.servidorNombre}>{pruebaTool.herramienta}</h3>
                </div>
                <Boton variante="fantasma" compacto onClick={() => setPruebaTool(null)}>
                  Cerrar
                </Boton>
              </div>
              <textarea
                className={estilos.areaOrden}
                rows={3}
                spellCheck={false}
                value={pruebaArgs}
                onChange={(e) => setPruebaArgs(e.target.value)}
                placeholder='{"path": "C:\\Users"}'
              />
              <div className={estilos.ordenPie}>
                <span className={estilos.notaLateral}>Argumentos en formato JSON</span>
                <Boton variante="acento" compacto onClick={() => void correrPruebaTool()} disabled={probandoTool}>
                  {probandoTool ? "Ejecutando…" : "Ejecutar herramienta"}
                </Boton>
              </div>
              {pruebaResultado ? <pre className={estilos.codigoJson}>{pruebaResultado}</pre> : null}
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
