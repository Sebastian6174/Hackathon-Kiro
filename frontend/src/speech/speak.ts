// Persona 1 · Frontend · spec frontend-app
// Tarea 6. Lectura en voz alta con la voz del navegador (es-CO). TODO: pedir primero el audio a POST /voz (Polly)
// y usar esto solo como respaldo cuando el backend responda 503.

export function vozDisponible(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/**
 * Lee el texto en voz alta. Devuelve el mismo texto para que quien llama lo muestre en pantalla:
 * nada llega solo por audio (principio del producto).
 */
export function hablar(texto: string, alTerminar?: () => void): string {
  if (!vozDisponible() || !texto.trim()) {
    alTerminar?.();
    return texto;
  }
  window.speechSynthesis.cancel();
  const frase = new SpeechSynthesisUtterance(texto);
  frase.lang = "es-CO";
  const voz = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith("es"));
  if (voz) frase.voice = voz;
  frase.onend = () => alTerminar?.();
  frase.onerror = () => alTerminar?.();
  window.speechSynthesis.speak(frase);
  return texto;
}

export function detenerVoz(): void {
  if (vozDisponible()) window.speechSynthesis.cancel();
}
