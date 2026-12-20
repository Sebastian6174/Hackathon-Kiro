// Tarea 11 · spec frontend-app · pantalla de Ajustes: auto-inicio Windows, grabador de hotkeys globales (Voz, Cámara, Ambos) y cámara.
import { useEffect, useState } from "react";
import { useCamara } from "../camera/CamaraContext";
import { PageHeader } from "../components/layout/PageHeader";
import { Interruptor } from "../components/ui/Interruptor";
import { Selector } from "../components/ui/Selector";
import {
  configurarAutoinicioWindows,
  esAppEscritorio,
  obtenerAutoinicioWindows,
} from "../lib/escritorio";
import { combinacionDesdeEvento, type HotkeysGlobales } from "../lib/hotkeys";
import type { NivelFiltroRuido } from "../lib/voskVoz";
import { useAppState } from "../state/AppState";
import estilos from "./Ajustes.module.css";

const VOCES = ["Natural · es-CO", "Clara · es-MX", "Suave · es-ES"] as const;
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
    hotkeys,
    actualizarHotkey,
    restablecerHotkeys,
    avisar,
  } = useAppState();
  const enEscritorio = esAppEscritorio();
  const [voz, setVoz] = useState<string>(VOCES[0]);
  const [autoinicio, setAutoinicio] = useState(false);
  const [grabandoCampo, setGrabandoCampo] = useState<keyof HotkeysGlobales | null>(null);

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

        <section className={estilos.fila}>
          <div className={estilos.textos}>
            <h2 className={estilos.nombre}>Voz de salida</h2>
            <p className={estilos.detalle}>Con la que se lee en voz alta la traducción. Siempre se muestra también en pantalla.</p>
          </div>
          <div className={estilos.control}>
            <Selector etiqueta="Voz" caja opciones={VOCES} valor={voz} onChange={setVoz} />
          </div>
        </section>
      </div>
    </div>
  );
}
