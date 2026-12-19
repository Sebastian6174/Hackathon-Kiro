// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Pasa un punto normalizado de MediaPipe (0 a 1 sobre el video) a píxeles del canvas,
// respetando el recorte de `object-fit: cover` que usa el video.
export interface PuntoPantalla {
  x: number;
  y: number;
}

export function proyectar(
  punto: { x: number; y: number },
  anchoVideo: number,
  altoVideo: number,
  anchoCanvas: number,
  altoCanvas: number,
): PuntoPantalla {
  if (anchoVideo <= 0 || altoVideo <= 0) return { x: punto.x * anchoCanvas, y: punto.y * altoCanvas };
  const escala = Math.max(anchoCanvas / anchoVideo, altoCanvas / altoVideo);
  const desfaseX = (anchoCanvas - anchoVideo * escala) / 2;
  const desfaseY = (altoCanvas - altoVideo * escala) / 2;
  return { x: punto.x * anchoVideo * escala + desfaseX, y: punto.y * altoVideo * escala + desfaseY };
}
