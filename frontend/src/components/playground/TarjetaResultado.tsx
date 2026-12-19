// Tarea 15 · spec frontend-app · tarjeta con el resultado de ejecutar una acción: texto grande, URL abierta,
// resultado de webhook y paso a paso de un pipeline. Todo lo que se dice en voz alta también se ve aquí.
import type { ResultadoAccion } from "../../api/types";
import type { ResultadoVisible } from "../../hooks/useEjecucion";
import { Boton } from "../ui/Boton";
import estilos from "./tarjetaResultado.module.css";

function Paso({ paso }: { paso: Exclude<ResultadoAccion, { tipo: "pipeline" }> }) {
  if (paso.tipo === "texto") {
    return (
      <p className={estilos.texto}>
        {paso.texto}
        {paso.modo === "voz" ? <span className={estilos.nota}> · leído en voz alta</span> : null}
      </p>
    );
  }
  if (paso.tipo === "url") {
    return (
      <p className={estilos.linea}>
        Se abrió en una pestaña nueva: <span className={estilos.codigo}>{paso.url}</span>
      </p>
    );
  }
  return (
    <p className={[estilos.linea, paso.ok ? "" : estilos.error].join(" ")}>
      {paso.ok ? "Aviso enviado" : "El aviso no se pudo enviar"}
      {paso.codigo_http !== null ? ` · código ${paso.codigo_http}` : ""}
    </p>
  );
}

export function TarjetaResultado({ datos, onCerrar }: { datos: ResultadoVisible; onCerrar: () => void }) {
  const fallo = datos.estado !== "ejecutada";
  const r = datos.resultado;
  return (
    <section className={[estilos.tarjeta, fallo ? estilos.tarjetaError : ""].join(" ")} role="status" aria-live="polite" aria-label="Resultado del atajo">
      <header className={estilos.cabecera}>
        <p className="rotulo">
          {datos.gestoNombre} · {datos.estado === "ejecutada" ? "ejecutado" : datos.estado === "cancelada" ? "cancelado" : "falló"}
        </p>
        <Boton variante="fantasma" compacto onClick={onCerrar}>
          Cerrar
        </Boton>
      </header>
      {r === null ? <p className={estilos.linea}>{datos.mensaje}</p> : null}
      {r !== null && r.tipo !== "pipeline" ? <Paso paso={r} /> : null}
      {r !== null && r.tipo === "pipeline" ? (
        <ol className={estilos.pasos}>
          {r.pasos.map((p, i) => (
            <li key={i}>
              <span className={estilos.numero}>Paso {i + 1}</span>
              <Paso paso={p} />
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
