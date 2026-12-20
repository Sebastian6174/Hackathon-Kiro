// Combinaciones globales personalizables para activar/pausar escucha (Voz, Cámara o ambos).
export interface HotkeysGlobales {
  escucha: string;
  voz: string;
  camara: string;
}

export const HOTKEYS_POR_DEFECTO: HotkeysGlobales = {
  escucha: "Ctrl + Alt + E",
  voz: "Ctrl + Alt + V",
  camara: "Ctrl + Alt + G",
};

const CLAVE_HOTKEYS = "senas-vivas.hotkeys.v1";

export function leerHotkeys(): HotkeysGlobales {
  try {
    const crudo = window.localStorage.getItem(CLAVE_HOTKEYS);
    if (!crudo) return { ...HOTKEYS_POR_DEFECTO };
    const p = JSON.parse(crudo) as Partial<HotkeysGlobales>;
    return {
      escucha: typeof p.escucha === "string" && p.escucha.trim() ? p.escucha.trim() : HOTKEYS_POR_DEFECTO.escucha,
      voz: typeof p.voz === "string" && p.voz.trim() ? p.voz.trim() : HOTKEYS_POR_DEFECTO.voz,
      camara: typeof p.camara === "string" && p.camara.trim() ? p.camara.trim() : HOTKEYS_POR_DEFECTO.camara,
    };
  } catch {
    return { ...HOTKEYS_POR_DEFECTO };
  }
}

export function guardarHotkeys(hotkeys: HotkeysGlobales): void {
  try {
    window.localStorage.setItem(CLAVE_HOTKEYS, JSON.stringify(hotkeys));
  } catch {
    /* ignorar */
  }
}

function normalizarTecla(e: KeyboardEvent): string | null {
  const k = e.key;
  if (k === "Control" || k === "Alt" || k === "Shift" || k === "Meta" || k === "AltGraph") return null;
  if (k === " ") return "Space";
  if (k === "Enter") return "Enter";
  if (k === "Tab") return "Tab";
  if (k === "ArrowUp") return "Up";
  if (k === "ArrowDown") return "Down";
  if (k === "ArrowLeft") return "Left";
  if (k === "ArrowRight") return "Right";
  if (/^F([1-9]|1[0-2])$/i.test(k)) return k.toUpperCase();
  // Usamos e.code (KeyA..KeyZ, Digit0..Digit9) cuando está disponible para evitar caracteres raros con Alt/Shift.
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5);
  if (k.length === 1 && /^[a-z0-9]$/i.test(k)) return k.toUpperCase();
  return null;
}

/** Convierte un evento de teclado en una combinación válida (exige al menos Ctrl, Alt o Shift + una tecla). */
export function combinacionDesdeEvento(e: KeyboardEvent): string | null {
  const tecla = normalizarTecla(e);
  if (!tecla) return null;
  const partes: string[] = [];
  if (e.ctrlKey) partes.push("Ctrl");
  if (e.altKey) partes.push("Alt");
  if (e.shiftKey) partes.push("Shift");
  if (partes.length === 0) return null;
  partes.push(tecla);
  return partes.join(" + ");
}

/** Comprueba si un KeyboardEvent coincide exactamente con la combinación guardada (ej. "Ctrl + Shift + G"). */
export function coincideEventoConCombinacion(e: KeyboardEvent, combinacion: string): boolean {
  const actual = combinacionDesdeEvento(e);
  if (!actual) return false;
  return actual.toLowerCase() === combinacion.trim().toLowerCase();
}
