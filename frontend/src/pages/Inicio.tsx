// Pantalla de Inicio: flor de Iris en 3D interactiva al centro con ambientación de acuarela e información abierta alrededor.
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { listarSenas } from "../api/client";
import { Icon } from "../components/icons/Icon";
import { LogoIris } from "../components/icons/LogoIris";
import { FlorIris3D } from "../components/inicio/FlorIris3D";
import { Boton } from "../components/ui/Boton";
import { listarComandosVoz } from "../lib/comandosVoz";
import { listarFlujosGuardados } from "../lib/flujosGuardados";
import { usePulso } from "../state/PulsoContext";
import estilos from "./Inicio.module.css";

const CLAVE_SONIDO_INICIO = "senas-vivas.sonido-inicio.v1";

function leerSonidoInicio(): boolean {
  try {
    const v = window.localStorage.getItem(CLAVE_SONIDO_INICIO);
    if (v === "false") return false;
  } catch {
    /* ignorar */
  }
  return true;
}

export function Inicio() {
  const navegar = useNavigate();
  const { config: configLoto, activo: lotoActivo } = usePulso();
  const [totalSenas, setTotalSenas] = useState<number | null>(null);
  const [totalVoces] = useState(() => listarComandosVoz().length);
  const [totalFlujos] = useState(() => listarFlujosGuardados().length);
  const [destello, setDestello] = useState(false);
  const [sonidoInicio, setSonidoInicio] = useState<boolean>(leerSonidoInicio);

  const raizRef = useRef<HTMLDivElement | null>(null);
  const punteroRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const alternarSonidoInicio = () => {
    setSonidoInicio((prev) => {
      const siguiente = !prev;
      try {
        window.localStorage.setItem(CLAVE_SONIDO_INICIO, String(siguiente));
      } catch {
        /* ignorar */
      }
      return siguiente;
    });
  };

  useEffect(() => {
    let vigente = true;
    listarSenas()
      .then((lista) => {
        if (vigente) setTotalSenas(lista.length);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, []);

  const alMoverPuntero = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = raizRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    punteroRef.current.x = Math.max(-1, Math.min(1, nx));
    punteroRef.current.y = Math.max(-1, Math.min(1, ny));
  };

  const alSalirPuntero = () => {
    punteroRef.current.x = 0;
    punteroRef.current.y = 0;
  };

  const alFlorecer = () => {
    setDestello(true);
    window.setTimeout(() => setDestello(false), 900);
  };

  return (
    <div
      ref={raizRef}
      className={estilos.pagina}
      onPointerMove={alMoverPuntero}
      onPointerLeave={alSalirPuntero}
    >
      {/* ---------- Veladuras sutiles de acuarela integradas al fondo oscuro ---------- */}
      <div className={estilos.fondoAcuarela} aria-hidden="true">
        <span className={[estilos.mancha, estilos.manchaVioleta].join(" ")} />
        <span className={[estilos.mancha, estilos.manchaAgua].join(" ")} />
        <span
          className={[
            estilos.mancha,
            estilos.manchaLima,
            destello ? estilos.manchaDestello : "",
          ].join(" ")}
        />
        <svg className={estilos.trazoBotanico} viewBox="0 0 600 600" fill="none">
          <path
            d="M60 540C140 420 210 310 310 250C400 195 495 160 560 90"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="3 7"
          />
          <circle cx="310" cy="250" r="145" stroke="currentColor" strokeWidth="0.8" opacity="0.4" />
          <circle cx="310" cy="250" r="215" stroke="currentColor" strokeWidth="0.6" opacity="0.22" />
        </svg>
      </div>

      {/* ---------- Flor de Iris 3D integrada a pantalla completa (sin recortes en pétalos) ---------- */}
      <div className={estilos.capaFlorFull}>
        <FlorIris3D
          punteroRef={punteroRef}
          sonidoActivo={sonidoInicio}
          alFlorecer={alFlorecer}
        />
      </div>

      {/* ---------- Escenario principal alrededor de la Flor de Iris 3D ---------- */}
      <section className={estilos.escenario}>
        {/* Flanco izquierdo: marca IRIS, contexto y CTA principal para Loto */}
        <div className={estilos.columnaIzq}>
          <div className={estilos.marcaCabecera}>
            <span className={estilos.marcaFlor}>
              <LogoIris tamano={36} />
            </span>
            <h1 className={estilos.titulo}>IRIS</h1>
          </div>

          <p className={estilos.descripcion}>
            Traduce lengua de señas en tiempo real, crea gestos y comandos de voz sin internet,
            diseña flujos visuales y controla tu computador con <strong>Loto</strong> desde cualquier ventana.
          </p>

          <div className={estilos.acciones}>
            <Boton
              variante="acento"
              compacto
              aria-label={
                lotoActivo
                  ? "Loto está activo. Abrir panel de control de Loto"
                  : "Abrir Loto: asistente de control por voz y pantalla"
              }
              onClick={() => navegar("/agente")}
            >
              {lotoActivo ? "Loto activo · Abrir" : "Abrir Loto"}
            </Boton>
            <Boton
              variante="contorno"
              compacto
              aria-label="Ir a Traducir: abre la cámara para traducir lengua de señas en tiempo real"
              onClick={() => navegar("/traducir")}
            >
              Ir a Traducir
            </Boton>
            <Link
              to="/registrar"
              className={estilos.enlaceTexto}
              aria-label="Registrar seña o voz: graba nuevas señas, gestos o comandos de voz sin internet"
            >
              Registrar seña o voz
            </Link>
          </div>

          <div className={estilos.metricasLinea} aria-label="Resumen de tu espacio">
            <span className={estilos.metricaItem}>
              <strong>{totalSenas === null ? "—" : totalSenas}</strong> señas
            </span>
            <span className={estilos.separadorPunto} aria-hidden="true">·</span>
            <span className={estilos.metricaItem}>
              <strong>{totalVoces}</strong> voces
            </span>
            <span className={estilos.separadorPunto} aria-hidden="true">·</span>
            <span className={estilos.metricaItem}>
              <strong>{totalFlujos}</strong> flujos
            </span>
            <span className={estilos.separadorPunto} aria-hidden="true">·</span>
            <span className={estilos.metricaItem}>
              Atajo Loto: <code>{configLoto.atajoTecla}</code>
            </span>
          </div>
        </div>

        {/* Centro transparente para dejar visible e interactiva la Flor 3D de fondo */}
        <div className={estilos.columnaFlor} aria-hidden="true" />

        {/* Flanco derecho: bloques editoriales abiertos integrados directamente a la página */}
        <div className={estilos.columnaDer} aria-label="Secciones principales de Iris">
          <article className={[estilos.bloqueArea, estilos.tonoVioleta].join(" ")}>
            <div className={estilos.bloqueTop}>
              <Icon nombre="mano" tamano={16} className={estilos.iconoArea} />
              <span className="rotulo">Señas</span>
            </div>
            <h2 className={estilos.areaTitulo}>Diccionario, gestos y voces</h2>
            <p className={estilos.areaDesc}>
              Graba nuevas señas de LSC, gestos personales o comandos de voz offline y consúltalos en tu Biblioteca.
            </p>
            <div className={estilos.areaLinks}>
              <Link
                to="/registrar"
                className={estilos.linkPrincipal}
                aria-label="Ir a Registrar seña"
              >
                Registrar seña
                <Icon nombre="flechaDer" tamano={13} />
              </Link>
              <Link
                to="/biblioteca"
                className={estilos.linkSutil}
                aria-label="Ir a Biblioteca de señas y voces"
              >
                Biblioteca
              </Link>
            </div>
          </article>

          <article className={[estilos.bloqueArea, estilos.tonoLima].join(" ")}>
            <div className={estilos.bloqueTop}>
              <Icon nombre="loto" tamano={16} className={estilos.iconoArea} />
              <span className="rotulo">Automatización</span>
            </div>
            <h2 className={estilos.areaTitulo}>Loto, Atajos y Flujos</h2>
            <p className={estilos.areaDesc}>
              Ejecuta tareas por voz, pantalla o gestos, y encadena flujos visuales reutilizables con herramientas MCP.
            </p>
            <div className={estilos.areaLinks}>
              <Link to="/agente" className={estilos.linkPrincipal} aria-label="Ir a Loto">
                Ir a Loto
                <Icon nombre="flechaDer" tamano={13} />
              </Link>
              <Link to="/atajos" className={estilos.linkSutil} aria-label="Ir a Atajos con gestos">
                Atajos
              </Link>
              <Link to="/flujos" className={estilos.linkSutil} aria-label="Ir al editor de Flujos">
                Flujos
              </Link>
            </div>
          </article>

          <article className={[estilos.bloqueArea, estilos.tonoAgua].join(" ")}>
            <div className={estilos.bloqueTop}>
              <Icon nombre="traducir" tamano={16} className={estilos.iconoArea} />
              <span className="rotulo">Comunicación</span>
            </div>
            <h2 className={estilos.areaTitulo}>Traducir y videollamadas</h2>
            <p className={estilos.areaDesc}>
              Interpreta señas en vivo con lectura neural bilingüe y cámara con subtítulos para Meet, Teams o Zoom.
            </p>
            <div className={estilos.areaLinks}>
              <Link
                to="/traducir"
                className={estilos.linkPrincipal}
                aria-label="Empezar a traducir lengua de señas"
              >
                Empezar a traducir
                <Icon nombre="flechaDer" tamano={13} />
              </Link>
              <Link
                to="/ajustes?tab=voz"
                className={estilos.linkSutil}
                aria-label="Configurar voz y videollamadas en Ajustes"
              >
                Voz y llamada
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* ---------- Control discreto de sonido de la flor en Inicio ---------- */}
      <button
        type="button"
        className={[estilos.botonAmbiente, !sonidoInicio ? estilos.botonAmbienteMute : ""].join(" ")}
        aria-pressed={!sonidoInicio}
        aria-label={
          sonidoInicio
            ? "Silenciar sonidos al abrir y cerrar la flor"
            : "Activar sonidos al abrir y cerrar la flor"
        }
        title={sonidoInicio ? "Silenciar sonidos de la flor" : "Activar sonidos de la flor"}
        onClick={alternarSonidoInicio}
      >
        <Icon nombre={sonidoInicio ? "volumen" : "volumenMute"} tamano={16} />
      </button>
    </div>
  );
}
