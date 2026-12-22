// Pantalla de Inicio: bienvenida, contexto general de Iris y accesos directos a sus tres áreas principales.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { listarSenas } from "../api/client";
import { Icon } from "../components/icons/Icon";
import { LogoIris } from "../components/icons/LogoIris";
import { Boton } from "../components/ui/Boton";
import { listarComandosVoz } from "../lib/comandosVoz";
import { listarFlujosGuardados } from "../lib/flujosGuardados";
import { usePulso } from "../state/PulsoContext";
import estilos from "./Inicio.module.css";

export function Inicio() {
  const navegar = useNavigate();
  const { config: configLoto, activo: lotoActivo } = usePulso();
  const [totalSenas, setTotalSenas] = useState<number | null>(null);
  const [totalVoces] = useState(() => listarComandosVoz().length);
  const [totalFlujos] = useState(() => listarFlujosGuardados().length);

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

  return (
    <div className={estilos.pagina}>
      {/* ---------- Bienvenida principal ---------- */}
      <section className={estilos.hero}>
        <div className={estilos.heroIzq}>
          <div className={estilos.marcaLinea}>
            <LogoIris tamano={34} />
            <span className="rotulo">Asistente de accesibilidad y control local</span>
          </div>
          <h1 className={estilos.titulo}>Bienvenido a Iris</h1>
          <p className={estilos.descripcion}>
            Traduce lengua de señas en tiempo real, registra tus propios gestos y comandos de voz sin internet,
            encadena flujos de trabajo y controla tu computador con <strong>Loto</strong> desde cualquier ventana.
          </p>
          <div className={estilos.heroAcciones}>
            <Boton variante="acento" compacto onClick={() => navegar("/traducir")}>
              Ir a Traducir
            </Boton>
            <Boton variante="contorno" compacto onClick={() => navegar("/registrar")}>
              Registrar seña o voz
            </Boton>
            <Boton variante="fantasma" compacto onClick={() => navegar("/agente")}>
              {lotoActivo ? "Loto activo · Ver estado" : "Abrir Loto"}
            </Boton>
          </div>
        </div>

        <aside className={estilos.resumenPanel} aria-label="Resumen de tu espacio">
          <p className="rotulo">Tu espacio en este PC</p>
          <div className={estilos.resumenGrid}>
            <div className={estilos.resumenItem}>
              <span className={estilos.resumenValor}>{totalSenas === null ? "—" : totalSenas}</span>
              <span className={estilos.resumenEtiqueta}>Señas registradas</span>
            </div>
            <div className={estilos.resumenItem}>
              <span className={estilos.resumenValor}>{totalVoces}</span>
              <span className={estilos.resumenEtiqueta}>Comandos de voz</span>
            </div>
            <div className={estilos.resumenItem}>
              <span className={estilos.resumenValor}>{totalFlujos}</span>
              <span className={estilos.resumenEtiqueta}>Flujos guardados</span>
            </div>
            <div className={estilos.resumenItem}>
              <span className={estilos.resumenValorTecla}>{configLoto.atajoTecla}</span>
              <span className={estilos.resumenEtiqueta}>Atajo global de Loto</span>
            </div>
          </div>
        </aside>
      </section>

      {/* ---------- Las tres áreas de Iris ---------- */}
      <section className={estilos.areasGrid} aria-label="Áreas principales">
        <article className={estilos.areaCard}>
          <div className={estilos.areaIcono}>
            <Icon nombre="mano" tamano={22} />
          </div>
          <div className={estilos.areaTexto}>
            <span className="rotulo">Señas</span>
            <h2 className={estilos.areaTitulo}>Crea y organiza tu diccionario</h2>
            <p className={estilos.areaDesc}>
              Graba nuevas señas de LSC, gestos personales de atajo o comandos de voz offline y consúltalos cuando quieras en tu Biblioteca.
            </p>
          </div>
          <div className={estilos.areaEnlaces}>
            <Link to="/registrar" className={estilos.enlaceArea}>
              Registrar seña
              <Icon nombre="flechaDer" tamano={14} />
            </Link>
            <Link to="/biblioteca" className={estilos.enlaceSecundario}>
              Ver biblioteca
            </Link>
          </div>
        </article>

        <article className={estilos.areaCard}>
          <div className={estilos.areaIcono}>
            <Icon nombre="loto" tamano={22} />
          </div>
          <div className={estilos.areaTexto}>
            <span className="rotulo">Automatización</span>
            <h2 className={estilos.areaTitulo}>Loto, Atajos y Flujos</h2>
            <p className={estilos.areaDesc}>
              Ejecuta tareas en tu PC con gestos, voz sin conexión, flujos encadenados o pidiéndole directamente a Loto que vea tu pantalla y actúe por ti.
            </p>
          </div>
          <div className={estilos.areaEnlaces}>
            <Link to="/agente" className={estilos.enlaceArea}>
              Abrir Loto
              <Icon nombre="flechaDer" tamano={14} />
            </Link>
            <Link to="/flujos" className={estilos.enlaceSecundario}>
              Flujos
            </Link>
            <Link to="/atajos" className={estilos.enlaceSecundario}>
              Atajos
            </Link>
          </div>
        </article>

        <article className={estilos.areaCard}>
          <div className={estilos.areaIcono}>
            <Icon nombre="traducir" tamano={22} />
          </div>
          <div className={estilos.areaTexto}>
            <span className="rotulo">Comunicación</span>
            <h2 className={estilos.areaTitulo}>Traduce en vivo y en videollamadas</h2>
            <p className={estilos.areaDesc}>
              Convierte tus señas en frases claras en español, léelas con voces neurales bilingües y compártelas en Google Meet, Teams o Zoom.
            </p>
          </div>
          <div className={estilos.areaEnlaces}>
            <Link to="/traducir" className={estilos.enlaceArea}>
              Empezar a traducir
              <Icon nombre="flechaDer" tamano={14} />
            </Link>
            <Link to="/ajustes?tab=voz" className={estilos.enlaceSecundario}>
              Configurar voz
            </Link>
          </div>
        </article>
      </section>

      {/* ---------- Guía rápida de 3 pasos ---------- */}
      <section className={estilos.pasosSeccion} aria-label="Cómo empezar">
        <div className={estilos.pasosCabecera}>
          <p className="rotulo">Cómo empezar</p>
          <Link to="/ajustes" className={estilos.enlaceSecundario}>
            Abrir Ajustes
          </Link>
        </div>
        <div className={estilos.pasosGrid}>
          <div className={estilos.pasoItem}>
            <span className={estilos.pasoNumero}>01</span>
            <div>
              <h3 className={estilos.pasoTitulo}>Graba tus primeras señas o voces</h3>
              <p className={estilos.pasoDesc}>
                Desde <strong>Registrar seña</strong> puedes añadir palabras para traducir, gestos rápidos o frases habladas offline.
              </p>
            </div>
          </div>
          <div className={estilos.pasoItem}>
            <span className={estilos.pasoNumero}>02</span>
            <div>
              <h3 className={estilos.pasoTitulo}>Configura tus claves y preferencias</h3>
              <p className={estilos.pasoDesc}>
                En <strong>Ajustes</strong> guardas tus claves API en caché local, eliges la voz neural, la iluminación y tus atajos globales.
              </p>
            </div>
          </div>
          <div className={estilos.pasoItem}>
            <span className={estilos.pasoNumero}>03</span>
            <div>
              <h3 className={estilos.pasoTitulo}>Úsalo desde cualquier ventana</h3>
              <p className={estilos.pasoDesc}>
                Mientras Iris esté abierto, pulsa <strong>{configLoto.atajoTecla}</strong> para activar Loto o dispara tus atajos y flujos en segundo plano.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
