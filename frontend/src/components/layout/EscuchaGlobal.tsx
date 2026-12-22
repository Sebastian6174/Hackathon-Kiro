// Servicio global montado en AppShell: mantiene activa la escucha de voz offline (Vosk)
// y los atajos globales de teclado (Ctrl+Alt+E y Ctrl+Alt+V) sin importar qué pantalla o app de Windows esté abierta.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ejecutarPeticionApi } from "../../api/client";
import { coincideComandoVoz, listarComandosVoz } from "../../lib/comandosVoz";
import { crearAdaptadorReal, ejecutarFlujo } from "../../lib/ejecutorFlujo";
import {
  configurarAtajosGlobalesWindows,
  confirmarFlotanteEscritorio,
  describirAccionEscritorio,
  ejecutarAccionEscritorio,
  esAppEscritorio,
  leerAtajosGlobalesWindows,
  listarAccionesEscritorio,
  mostrarTextoFlotanteEscritorio,
  parsearCabecerasApi,
  type AccionEscritorio,
} from "../../lib/escritorio";
import { registrarActividadLocal } from "../../lib/flujosGuardados";
import { coincideEventoConCombinacion } from "../../lib/hotkeys";
import { iniciarEscuchaVosk, type SesionVosk } from "../../lib/voskVoz";
import { EVENTO_STT_CONFIG } from "../../lib/sttConfig";
import { estaHablandoSistema, hablar, suscribirEstadoHabla } from "../../speech/speak";
import { useAppState } from "../../state/AppState";

export function EscuchaGlobal() {
  const ubicacion = useLocation();
  const enEscritorio = esAppEscritorio();
  const {
    modoEscucha,
    escuchaVoz,
    filtrarRuido,
    nivelFiltroRuido,
    setModoEscucha,
    setEscuchaVoz,
    setNivelMicro,
    setParcialVoz,
    setUltimaVoz,
    silenciarVozPor,
    estaVozSilenciada,
    hotkeys,
    avisar,
  } = useAppState();

  const sesionVoskRef = useRef<SesionVosk | null>(null);
  const ultimoDisparoRef = useRef<{ id: string; t: number }>({ id: "", t: 0 });
  const ejecutandoAccionRef = useRef<boolean>(false);
  const ultimoHotkeyRef = useRef<number>(0);

  const estadoRef = useRef({
    modoEscucha,
    escuchaVoz,
    filtrarRuido,
    nivelFiltroRuido,
    setModoEscucha,
    setEscuchaVoz,
    setNivelMicro,
    setParcialVoz,
    setUltimaVoz,
    silenciarVozPor,
    estaVozSilenciada,
    hotkeys,
    avisar,
  });
  estadoRef.current = {
    modoEscucha,
    escuchaVoz,
    filtrarRuido,
    nivelFiltroRuido,
    setModoEscucha,
    setEscuchaVoz,
    setNivelMicro,
    setParcialVoz,
    setUltimaVoz,
    silenciarVozPor,
    estaVozSilenciada,
    hotkeys,
    avisar,
  };

  // Actualiza el filtro de ruido externo en vivo sin reiniciar el micrófono.
  useEffect(() => {
    sesionVoskRef.current?.actualizarFiltroRuido(filtrarRuido, nivelFiltroRuido);
  }, [filtrarRuido, nivelFiltroRuido]);

  // Cuando el sistema habla por parlantes, vacía el búfer de Vosk y limpia el parcial para evitar eco/bucles.
  useEffect(() => {
    return suscribirEstadoHabla((hablando) => {
      if (hablando) {
        sesionVoskRef.current?.reiniciar();
        estadoRef.current.setParcialVoz("");
        estadoRef.current.setNivelMicro(0);
      } else {
        sesionVoskRef.current?.reiniciar();
      }
    });
  }, []);

  // Sincroniza las combinaciones personalizadas del usuario con RegisterHotKey en Windows.
  useEffect(() => {
    if (!enEscritorio) return;
    void configurarAtajosGlobalesWindows(hotkeys);
  }, [enEscritorio, hotkeys]);

  const ejecutarAccionGlobal = useCallback(
    async (nombreDisparador: string, local: AccionEscritorio): Promise<void> => {
      const requiereConfirmar = local.seguridad?.confirmar ?? (local.tipo === "flujo");
      if (requiereConfirmar && enEscritorio) {
        const titulo = local.tipo === "flujo" ? "Confirmar flujo" : "Confirmar atajo";
        const detalle = `¿Ejecutar «${local.tipo === "flujo" ? local.nombre : nombreDisparador}»?`;
        const ok = await confirmarFlotanteEscritorio(titulo, detalle, 4);
        if (!ok) {
          estadoRef.current.avisar(`Ejecución de «${nombreDisparador}» cancelada.`);
          return;
        }
      }

      if (local.tipo === "flujo") {
        const res = await ejecutarFlujo(local.flujo, crearAdaptadorReal(estadoRef.current.avisar));
        registrarActividadLocal({
          estado: "ejecutada",
          nombre: local.nombre,
          detalle: `Flujo ejecutado (${res.pasosEjecutados} nodos)`,
        });
        estadoRef.current.avisar(`Flujo «${local.nombre}» ejecutado (${res.pasosEjecutados} nodos).`);
        return;
      }

      if (local.tipo === "texto") {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(local.texto).catch(() => undefined);
        }
        if (enEscritorio) {
          void mostrarTextoFlotanteEscritorio("Iris · Texto", local.texto, 4500);
        }
        registrarActividadLocal({ estado: "ejecutada", nombre: "Texto", detalle: local.texto });
        estadoRef.current.avisar(`Texto: «${local.texto}»`);
        void hablar(local.texto);
        return;
      }

      if (local.tipo === "api") {
        const res = await ejecutarPeticionApi({
          url: local.url,
          metodo: local.metodo,
          cabeceras: parsearCabecerasApi(local.cabeceras),
          cuerpo: local.cuerpo,
          extraer: local.extraer,
        });
        const contenido = (res.extraido || res.texto || "").trim();
        if (!res.ok) {
          throw new Error(`API ${local.metodo} respondió ${res.estado || "sin conexión"}: ${contenido.slice(0, 140)}`);
        }
        const resumen = contenido ? contenido.slice(0, 220) : `API ${local.metodo} OK (${res.estado})`;
        if (enEscritorio && local.mostrarRespuesta) {
          void mostrarTextoFlotanteEscritorio(`API · ${local.metodo} (${res.estado})`, resumen, 5000);
        }
        registrarActividadLocal({
          estado: "ejecutada",
          nombre: `API ${local.metodo}`,
          detalle: resumen,
        });
        estadoRef.current.avisar(resumen);
        return;
      }

      if (local.tipo === "navegador" && !enEscritorio) {
        for (const u of local.urls) window.open(u, "_blank", "noopener,noreferrer");
        registrarActividadLocal({
          estado: "ejecutada",
          nombre: "Navegador",
          detalle: `Abiertas ${local.urls.length} página(s)`,
        });
        estadoRef.current.avisar(`Abriendo ${local.urls.length} página(s)…`);
        return;
      }

      const msg = await ejecutarAccionEscritorio(local);
      registrarActividadLocal({
        estado: "ejecutada",
        nombre: describirAccionEscritorio(local),
        detalle: msg,
      });
      estadoRef.current.avisar(msg);
    },
    [enEscritorio],
  );

  // Maneja eventos de teclas globales (Voz, Cámara o ambos) con aviso flotante en pantalla.
  const aplicarAtajoGlobal = useCallback(
    (accion: string) => {
      const ahora = Date.now();
      if (ahora - ultimoHotkeyRef.current < 350) return;
      ultimoHotkeyRef.current = ahora;

      if (accion === "alternar_escucha") {
        const algunoActivo = estadoRef.current.escuchaVoz || estadoRef.current.modoEscucha;
        const nuevo = !algunoActivo;
        estadoRef.current.setModoEscucha(nuevo);
        estadoRef.current.setEscuchaVoz(nuevo);
        const msg = nuevo ? "Modo escucha activado (Voz y Cámara)" : "Modo escucha pausado";
        estadoRef.current.avisar(msg);
        if (enEscritorio) {
          void mostrarTextoFlotanteEscritorio(`Atajo · ${estadoRef.current.hotkeys.escucha}`, msg, 2400);
        }
      } else if (accion === "alternar_voz") {
        const nuevo = !estadoRef.current.escuchaVoz;
        estadoRef.current.setEscuchaVoz(nuevo);
        const msg = nuevo ? "Micrófono de voz offline activado" : "Micrófono de voz pausado";
        estadoRef.current.avisar(msg);
        if (enEscritorio) {
          void mostrarTextoFlotanteEscritorio(`Atajo · ${estadoRef.current.hotkeys.voz}`, msg, 2400);
        }
      } else if (accion === "alternar_camara") {
        const nuevo = !estadoRef.current.modoEscucha;
        estadoRef.current.setModoEscucha(nuevo);
        const msg = nuevo ? "Cámara de gestos activada" : "Cámara de gestos pausada";
        estadoRef.current.avisar(msg);
        if (enEscritorio) {
          void mostrarTextoFlotanteEscritorio(`Atajo · ${estadoRef.current.hotkeys.camara}`, msg, 2400);
        }
      }
    },
    [enEscritorio],
  );

  // 1) Hotkeys globales a nivel de todo Windows (funcionan incluso con la app minimizada o en otra ventana).
  useEffect(() => {
    if (!enEscritorio) return;
    let vigente = true;
    const timer = window.setInterval(() => {
      void leerAtajosGlobalesWindows().then((eventos) => {
        if (!vigente || eventos.length === 0) return;
        for (const ev of eventos) aplicarAtajoGlobal(ev);
      });
    }, 200);
    return () => {
      vigente = false;
      window.clearInterval(timer);
    };
  }, [enEscritorio, aplicarAtajoGlobal]);

  // 2) Respaldo de teclado dentro de la ventana (útil también en el navegador web).
  useEffect(() => {
    const alTecla = (e: KeyboardEvent) => {
      if (document.body.dataset.grabandoHotkey === "true") return;
      const hk = estadoRef.current.hotkeys;
      if (coincideEventoConCombinacion(e, hk.escucha)) {
        e.preventDefault();
        aplicarAtajoGlobal("alternar_escucha");
      } else if (coincideEventoConCombinacion(e, hk.voz)) {
        e.preventDefault();
        aplicarAtajoGlobal("alternar_voz");
      } else if (coincideEventoConCombinacion(e, hk.camara)) {
        e.preventDefault();
        aplicarAtajoGlobal("alternar_camara");
      }
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [aplicarAtajoGlobal]);

  // 3) Escucha continua de voz en TODA la app (se pausa solo en /registrar para no chocar con el grabador).
  const pausadoPorGrabador = ubicacion.pathname.startsWith("/registrar");
  const [sttVersion, setSttVersion] = useState(0);

  useEffect(() => {
    const alCambiarStt = () => setSttVersion((v) => v + 1);
    window.addEventListener(EVENTO_STT_CONFIG, alCambiarStt);
    return () => window.removeEventListener(EVENTO_STT_CONFIG, alCambiarStt);
  }, []);

  useEffect(() => {
    if (!escuchaVoz || pausadoPorGrabador) {
      sesionVoskRef.current?.detener();
      sesionVoskRef.current = null;
      setNivelMicro(0);
      setParcialVoz("");
      return;
    }

    let activo = true;
    setUltimaVoz("Conectando micrófono con el motor de voz…");
    setParcialVoz("");

    const evaluarTexto = (texto: string, esFinal: boolean) => {
      if (!activo || ejecutandoAccionRef.current || estaHablandoSistema() || estadoRef.current.estaVozSilenciada()) {
        return;
      }
      const comandos = listarComandosVoz();
      const match = coincideComandoVoz(texto, comandos);
      if (!match) {
        if (esFinal) estadoRef.current.setUltimaVoz(`Escuché «${texto}» (sin comando coincidente).`);
        return;
      }
      const acciones = listarAccionesEscritorio();
      const accion = acciones[match.id];
      if (!accion) {
        if (esFinal) estadoRef.current.setUltimaVoz(`Escuché «${match.nombre}», pero aún no tiene tarea asignada.`);
        return;
      }
      const ahora = Date.now();
      if (ultimoDisparoRef.current.id === match.id && ahora - ultimoDisparoRef.current.t < 3500) {
        return;
      }
      ultimoDisparoRef.current = { id: match.id, t: ahora };
      ejecutandoAccionRef.current = true;
      sesionVoskRef.current?.reiniciar();
      estadoRef.current.setParcialVoz("");
      estadoRef.current.setUltimaVoz(`Escuché «${match.nombre}» → ejecutando…`);
      void ejecutarAccionGlobal(match.nombre, accion)
        .catch((e: unknown) =>
          estadoRef.current.avisar(e instanceof Error ? e.message : "Error ejecutando comando."),
        )
        .finally(() => {
          ejecutandoAccionRef.current = false;
          ultimoDisparoRef.current = { id: match.id, t: Date.now() };
          estadoRef.current.silenciarVozPor(1200);
          sesionVoskRef.current?.reiniciar();
        });
    };

    void iniciarEscuchaVosk({
      filtrarRuido: estadoRef.current.filtrarRuido,
      nivelFiltroRuido: estadoRef.current.nivelFiltroRuido,
      estaPausado: () =>
        ejecutandoAccionRef.current || estaHablandoSistema() || estadoRef.current.estaVozSilenciada(),
      onListo: (motor) => {
        if (!activo) return;
        const hayComandos = listarComandosVoz().length > 0;
        const etiqueta = motor.startsWith("moonshine")
          ? "Moonshine local"
          : motor === "deepgram-nova3"
            ? "Deepgram Nova-3"
            : motor === "groq-stt"
              ? "Groq Whisper"
              : motor === "openai-stt"
                ? "OpenAI Transcribe"
                : "Vosk local";
        estadoRef.current.setUltimaVoz(
          hayComandos
            ? `Micrófono activo (${etiqueta}). Di uno de tus comandos.`
            : `Micrófono activo (${etiqueta}). Graba un comando de voz para dispararlo.`,
        );
      },
      onNivel: (n) => {
        if (activo) estadoRef.current.setNivelMicro(n);
      },
      onParcial: (texto) => {
        if (!activo) return;
        estadoRef.current.setParcialVoz(texto);
        evaluarTexto(texto, false);
      },
      onFinal: (texto) => {
        if (!activo) return;
        estadoRef.current.setParcialVoz("");
        evaluarTexto(texto, true);
      },
      onError: (msg) => {
        if (!activo) return;
        estadoRef.current.setUltimaVoz(msg);
        estadoRef.current.setEscuchaVoz(false);
      },
    })
      .then((sesion) => {
        if (!activo) {
          sesion.detener();
          return;
        }
        sesionVoskRef.current = sesion;
      })
      .catch((e: unknown) => {
        if (!activo) return;
        estadoRef.current.setUltimaVoz(e instanceof Error ? e.message : "No se pudo iniciar el micrófono.");
        estadoRef.current.setEscuchaVoz(false);
      });

    return () => {
      activo = false;
      sesionVoskRef.current?.detener();
      sesionVoskRef.current = null;
      setNivelMicro(0);
      setParcialVoz("");
    };
  }, [escuchaVoz, pausadoPorGrabador, ejecutarAccionGlobal, setNivelMicro, setParcialVoz, setUltimaVoz, sttVersion]);

  return null;
}
