// Persona 1 · Frontend · spec frontend-app
// Tarea 13. Deja en public/models los archivos de MediaPipe para servirlos sin CDN:
//  - wasm/ se copia desde node_modules/@mediapipe/tasks-vision/wasm
//  - los modelos .task se descargan de storage.googleapis.com si faltan (usa --forzar para bajarlos de nuevo)
import { cp, mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const destino = join(raiz, "public", "models");
const forzar = process.argv.includes("--forzar");
const BASE = "https://storage.googleapis.com/mediapipe-models";
const MODELOS = {
  "holistic_landmarker.task": `${BASE}/holistic_landmarker/holistic_landmarker/float16/latest/holistic_landmarker.task`,
  // Respaldo si Holistic no carga en el equipo.
  "hand_landmarker.task": `${BASE}/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task`,
  "pose_landmarker_lite.task": `${BASE}/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task`,
};

async function existe(ruta) {
  try {
    return (await stat(ruta)).size > 0;
  } catch {
    return false;
  }
}

await mkdir(destino, { recursive: true });
await cp(join(raiz, "node_modules", "@mediapipe", "tasks-vision", "wasm"), join(destino, "wasm"), { recursive: true });
console.log("wasm copiado a public/models/wasm");

for (const [nombre, url] of Object.entries(MODELOS)) {
  const ruta = join(destino, nombre);
  if (!forzar && (await existe(ruta))) {
    console.log(`${nombre}: ya existe`);
    continue;
  }
  const respuesta = await fetch(url);
  if (!respuesta.ok) throw new Error(`No se pudo descargar ${nombre}: HTTP ${respuesta.status}`);
  await writeFile(ruta, Buffer.from(await respuesta.arrayBuffer()));
  console.log(`${nombre}: descargado`);
}
