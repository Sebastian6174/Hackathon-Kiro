// Tarea 11 · spec frontend-app · pantalla de Ajustes (no está en Figma): reúne cámara, modo escucha y voz con el mismo estilo.
import { useCamara } from "../camera/CamaraContext";
import { PageHeader } from "../components/layout/PageHeader";
import { Interruptor } from "../components/ui/Interruptor";
import { Selector } from "../components/ui/Selector";
import { useAppState } from "../state/AppState";
import { useState } from "react";
import estilos from "./Ajustes.module.css";

const VOCES = ["Natural · es-CO", "Clara · es-MX", "Suave · es-ES"] as const;

export function Ajustes() {
  const { dispositivos, dispositivoId, elegir, estado } = useCamara();
  const { modoEscucha, alternarModoEscucha } = useAppState();
  const [voz, setVoz] = useState<string>(VOCES[0]);

  const etiquetas = dispositivos.map((d) => d.etiqueta);
  const actual = dispositivos.find((d) => d.id === dispositivoId)?.etiqueta ?? etiquetas[0] ?? "";

  return (
    <div className={estilos.pagina}>
      <PageHeader rotulo="Preferencias" titulo="Ajustes" />
      <div className={estilos.lista}>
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
            <h2 className={estilos.nombre}>Modo escucha</h2>
            <p className={estilos.detalle}>Vigila la cámara en segundo plano para activar tus atajos con gestos.</p>
          </div>
          <Interruptor activo={modoEscucha} onChange={alternarModoEscucha} etiqueta="Modo escucha" />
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
