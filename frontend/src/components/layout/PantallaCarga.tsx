// Pantalla splash de arranque: espera a que el backend local responda antes de mostrar las vistas
// para evitar pantallas rojas de error durante los primeros segundos al abrir la app.
import { useEffect, useState } from "react";
import { urlBase } from "../../api/client";
import { Icon } from "../icons/Icon";
import { Boton } from "../ui/Boton";
import estilos from "./layout.module.css";

interface Props {
  alListo: () => void;
}

const MAX_INTENTOS_AVISO = 50; // ~32 s antes de mostrar botones de respaldo (sigue reintentando en segundo plano)
const INTERVALO_MS = 650;

export function PantallaCarga({ alListo }: Props) {
  const [intento, setIntento] = useState(0);
  const [agotado, setAgotado] = useState(false);
  const [reinicio, setReinicio] = useState(0);

  useEffect(() => {
    let vigente = true;
    let contador = 0;
    let timerId: number | null = null;
    setAgotado(false);
    setIntento(0);

    const probar = async () => {
      if (!vigente) return;
      contador += 1;
      setIntento(contador);
      const ctrl = new AbortController();
      const timeout = window.setTimeout(() => ctrl.abort(), 1800);
      try {
        const resp = await fetch(`${urlBase()}/senas`, { signal: ctrl.signal });
        window.clearTimeout(timeout);
        if (vigente && resp.ok) {
          alListo();
          return;
        }
      } catch {
        window.clearTimeout(timeout);
      }
      if (!vigente) return;
      if (contador >= MAX_INTENTOS_AVISO) {
        setAgotado(true);
      }
      // Sigue comprobando cada ~650 ms (o cada 2 s tras el aviso) para entrar automáticamente apenas responda.
      const espera = contador >= MAX_INTENTOS_AVISO ? 2000 : INTERVALO_MS;
      timerId = window.setTimeout(() => void probar(), espera);
    };

    void probar();
    return () => {
      vigente = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [alListo, reinicio]);

  const progreso = Math.min(94, 10 + intento * 2.5);

  return (
    <div className={estilos.splash} role="status" aria-live="polite">
      <div className={estilos.splashTarjeta}>
        <div className={estilos.splashLogo}>
          <Icon nombre="marca" tamano={42} />
        </div>
        <h1 className={estilos.splashTitulo}>Señas Vivas</h1>
        <p className={estilos.splashSubtitulo}>
          {agotado
            ? "El motor local tardó más de lo esperado en responder."
            : intento < 6
              ? "Iniciando motor de señas y voz offline…"
              : "Cargando modelos locales de reconocimiento…"}
        </p>

        {!agotado ? (
          <div className={estilos.splashBarra} aria-hidden="true">
            <div className={estilos.splashProgreso} style={{ width: `${progreso}%` }} />
          </div>
        ) : (
          <div className={estilos.splashAcciones}>
            <Boton variante="acento" onClick={() => setReinicio((n) => n + 1)}>
              Reintentar conexión
            </Boton>
            <Boton variante="contorno" onClick={alListo}>
              Entrar de todas formas
            </Boton>
          </div>
        )}
      </div>
    </div>
  );
}
