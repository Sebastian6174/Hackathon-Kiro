// Pantalla splash de arranque minimalista de Iris: solo muestra el logo SVG animado y el nombre «Iris».
import { useEffect, useState } from "react";
import { urlBase } from "../../api/client";
import { obtenerTokenSesionEscritorio } from "../../lib/escritorio";
import { LogoIris } from "../icons/LogoIris";
import { Boton } from "../ui/Boton";
import estilos from "./layout.module.css";

interface Props {
  alListo: () => void;
}

const MAX_INTENTOS_AVISO = 50; // ~32 s antes de ofrecer botones de respaldo
const INTERVALO_MS = 650;

export function PantallaCarga({ alListo }: Props) {
  const [agotado, setAgotado] = useState(false);
  const [reinicio, setReinicio] = useState(0);

  useEffect(() => {
    let vigente = true;
    let contador = 0;
    let timerId: number | null = null;
    setAgotado(false);

    const probar = async () => {
      if (!vigente) return;
      contador += 1;
      const ctrl = new AbortController();
      const timeout = window.setTimeout(() => ctrl.abort(), 1800);
      try {
        const token = await obtenerTokenSesionEscritorio();
        const headers: Record<string, string> = token ? { "X-Iris-Token": token } : {};
        const resp = await fetch(`${urlBase()}/salud`, { signal: ctrl.signal, headers });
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
      const espera = contador >= MAX_INTENTOS_AVISO ? 2000 : INTERVALO_MS;
      timerId = window.setTimeout(() => void probar(), espera);
    };

    void probar();
    return () => {
      vigente = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [alListo, reinicio]);

  return (
    <div className={estilos.splash} role="status" aria-label="Iris">
      <div className={estilos.splashTarjeta}>
        <div className={estilos.splashLogoIris}>
          <LogoIris tamano={92} animado />
        </div>
        <h1 className={estilos.splashTitulo}>Iris</h1>

        {agotado ? (
          <div className={estilos.splashAcciones}>
            <Boton variante="acento" onClick={() => setReinicio((n) => n + 1)}>
              Reintentar
            </Boton>
            <Boton variante="contorno" onClick={alListo}>
              Entrar
            </Boton>
          </div>
        ) : null}
      </div>
    </div>
  );
}
