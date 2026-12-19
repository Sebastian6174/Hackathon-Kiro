// Tarea 5 · spec frontend-app · cierra menús desplegables al hacer clic fuera o al pulsar Escape.
import { useEffect, type RefObject } from "react";

export function useCerrarAlExterior(
  ref: RefObject<HTMLElement | null>,
  abierto: boolean,
  cerrar: () => void,
): void {
  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) cerrar();
    };
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") cerrar();
    };
    document.addEventListener("pointerdown", alPulsar);
    document.addEventListener("keydown", alTeclear);
    return () => {
      document.removeEventListener("pointerdown", alPulsar);
      document.removeEventListener("keydown", alTeclear);
    };
  }, [ref, abierto, cerrar]);
}
