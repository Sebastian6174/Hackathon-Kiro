// Tarea 15 · spec frontend-app · conexión del playground: mensaje cuando el servidor aún no tiene el endpoint
// y mapeo de los tipos de la interfaz a la lista blanca del contrato.
import { ErrorApi } from "../api/client";
import type { Accion, AccionPipeline } from "../api/types";
import { esAppEscritorio } from "./escritorio";
import { mensajeDeError } from "./senas";

export const MENSAJE_NO_DISPONIBLE = "Esta función aún no está disponible en el servidor";
export const NOTA_ESCRITORIO = "Disponible en la app de escritorio";

/** 404 de ruta inexistente (FastAPI responde {detail}, sin código del contrato) o servidor inalcanzable. */
export function esNoDisponible(error: unknown): boolean {
  return error instanceof ErrorApi && ((error.codigo === "error_http" && error.estado === 404) || error.codigo === "sin_conexion");
}

export function mensajePlayground(error: unknown, porDefecto: string): string {
  return esNoDisponible(error) ? MENSAJE_NO_DISPONIBLE : mensajeDeError(error, porDefecto);
}

/** En web se permiten navegador, texto y API; en la app de escritorio Tauri se habilitan todos los tipos. */
export function tipoPermitido(tipo: string, enEscritorio?: boolean): boolean {
  const escritorio = typeof enEscritorio === "boolean" ? enEscritorio : esAppEscritorio();
  if (escritorio) {
    return tipo === "aplicacion" || tipo === "navegador" || tipo === "teclado" || tipo === "texto" || tipo === "comando" || tipo === "api";
  }
  return tipo === "navegador" || tipo === "texto" || tipo === "api";
}

/** Texto → `texto`; una URL → `url`; varias URL → `pipeline` de pasos `url`. null si falta algo o la URL no es https. */
export function accionDeInterfaz(tipo: string, entrada: { texto: string; urls: string[] }): Accion | null {
  if (tipo === "texto") {
    const texto = entrada.texto.trim().slice(0, 500);
    return texto === "" ? null : { tipo: "texto", texto, modo: "pantalla_grande" };
  }
  if (tipo === "navegador") {
    const urls = entrada.urls.map((u) => u.trim()).filter(Boolean);
    if (urls.length === 0 || urls.length > 5 || urls.some((u) => !u.toLowerCase().startsWith("https://"))) return null;
    if (urls.length === 1) return { tipo: "url", url: urls[0]! };
    return { tipo: "pipeline", pasos: urls.map((url) => ({ tipo: "url" as const, url })) };
  }
  return null;
}

export const NOMBRE_GESTO_AYUDA = "AYUDA";

/** Pipeline de la demo «AYUDA» (igual al de backend/playground/demo_ayuda.py); el webhook solo va si hay una URL https. */
export function pipelineAyuda(webhookUrl?: string): Accion {
  const pasos: AccionPipeline["pasos"] = [{ tipo: "texto", texto: "Necesito ayuda, soy sorda", modo: "pantalla_grande" }];
  const url = (webhookUrl ?? "").trim();
  if (url.toLowerCase().startsWith("https://")) {
    pasos.push({ tipo: "webhook", url, metodo: "POST", cuerpo: { mensaje: "{{usuario.nombre}} necesita ayuda" } });
  }
  return { tipo: "pipeline", nombre: NOMBRE_GESTO_AYUDA, pasos };
}

export function descripcionAccion(accion: Accion | null | undefined): string {
  if (!accion) return "Sin acción";
  if (accion.tipo === "texto") return `Mostrar «${accion.texto}»`;
  if (accion.tipo === "url") return `Abrir ${accion.url}`;
  if (accion.tipo === "webhook") return `Enviar aviso a ${accion.url}`;
  return `Flujo de ${accion.pasos.length} ${accion.pasos.length === 1 ? "paso" : "pasos"}`;
}
