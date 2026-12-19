// Tarea 15 · spec frontend-app · identificador del usuario para el encabezado X-Usuario-Id (MVP, sin autenticación real).
const CLAVE = "senas-vivas.usuario-id";
const LARGO_MAXIMO = 64;

/** Id de la variable VITE_USUARIO_ID; si no hay, uno aleatorio que se recuerda en este equipo. */
export function usuarioActual(): string {
  const configurado = import.meta.env.VITE_USUARIO_ID;
  if (typeof configurado === "string" && configurado.trim() !== "") return configurado.trim().slice(0, LARGO_MAXIMO);
  try {
    const guardado = globalThis.localStorage?.getItem(CLAVE);
    if (guardado) return guardado;
    const nuevo = `u_${Math.random().toString(36).slice(2, 10)}`;
    globalThis.localStorage?.setItem(CLAVE, nuevo);
    return nuevo;
  } catch {
    return "u_anonimo";
  }
}
