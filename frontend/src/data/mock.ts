// Tarea 2.2 · spec frontend-app · datos de ejemplo copiados del diseño de Figma.
// Se reemplazan por las respuestas del backend cuando exista (ver api/client.ts).
import type {
  AplicacionDetectada,
  Atajo,
  EntradaHistorial,
  EstadoFlujo,
  Mosaico,
  NavegadorDetectado,
  PasoFlujo,
  PlantillaNodo,
  PlantillaPaso,
  TipoAccion,
  Vecino,
} from "../types";
import type { NombreIcono } from "../components/icons/Icon";

// ---------------------------------------------------------------- Traducir
export const UMBRAL_DESCONOCIDA = 0.75;

export const GLOSAS_DEMO = ["YO", "DOLOR", "CABEZA"] as const;
export const FRASE_DEMO = "Me duele la cabeza.";

export const VECINOS_DEMO: Vecino[] = [
  { glosa: "DOLOR", similitud: 0.94 },
  { glosa: "DOLER", similitud: 0.81 },
  { glosa: "CANSADO", similitud: 0.62 },
];

export const HISTORIAL_DEMO: EntradaHistorial[] = [
  { id: "h1", texto: "Necesito una cita para mañana.", hora: "14:21" },
  { id: "h2", texto: "Gracias, sí.", hora: "14:20" },
];

// ---------------------------------------------------------------- Registrar
export const CATEGORIAS = ["Cita médica", "Saludos", "Números", "Colores", "Familia"] as const;

// ---------------------------------------------------------------- Biblioteca
/** Señas del vocabulario que no se muestran en la cuadrícula de ejemplo (el diseño dice 20 señas). */
export const SENAS_OCULTAS = 14;

export const MOSAICOS_INICIALES: Mosaico[] = [
  { id: "dolor", glosa: "DOLOR", subtitulo: "dolor, doler", tipo: "sena", estado: "validada" },
  { id: "cabeza", glosa: "CABEZA", subtitulo: "cabeza", tipo: "sena", estado: "validada" },
  { id: "medicina", glosa: "MEDICINA", subtitulo: "medicina, remedio", tipo: "sena", estado: "validada" },
  { id: "cita", glosa: "CITA", subtitulo: "cita, turno", tipo: "sena", estado: "validada" },
  { id: "gracias", glosa: "GRACIAS", subtitulo: "gracias", tipo: "sena", estado: "validada" },
  { id: "ayuda", glosa: "AYUDA", subtitulo: "ayuda, auxilio", tipo: "sena", estado: "validada" },
  { id: "palma-arriba", glosa: "PALMA ARRIBA", subtitulo: "Abre Chrome", tipo: "atajo", estado: "validada" },
  { id: "puno-giro", glosa: "PUÑO GIRO", subtitulo: "Flujo · Iniciar clase", tipo: "atajo", estado: "validada" },
];

// ---------------------------------------------------------------- Atajos
export const ATAJOS_INICIALES: Atajo[] = [
  { id: "palma-arriba", nombre: "Palma arriba", descripcion: "Abrir Google Chrome", usos: 42, activo: true, esFlujo: false },
  { id: "puno-giro", nombre: "Puño giro", descripcion: "Flujo · Iniciar clase (4 pasos)", usos: 18, activo: true, esFlujo: true },
  { id: "dos-dedos-derecha", nombre: "Dos dedos derecha", descripcion: "Tecla → · siguiente diapositiva", usos: 120, activo: true, esFlujo: false },
  { id: "ok-sostenido", nombre: "OK sostenido", descripcion: "Bloquear pantalla", usos: 6, activo: false, esFlujo: false },
  { id: "saludo", nombre: "Saludo", descripcion: "Decir «Hola, ¿en qué te ayudo?»", usos: 31, activo: true, esFlujo: false },
];

export const TEXTO_MODO_ESCUCHA =
  "La app vigila la cámara en segundo plano. Solo procesa puntos clave del cuerpo, nunca video.";

export const CONFIANZA_MINIMA = 0.85;

// ---------------------------------------------------------------- Nuevo atajo
export const TIPOS_ACCION: { id: TipoAccion; nombre: string }[] = [
  { id: "aplicacion", nombre: "Abrir aplicación" },
  { id: "navegador", nombre: "Abrir en navegador" },
  { id: "teclado", nombre: "Atajo de teclado" },
  { id: "texto", nombre: "Escribir texto" },
  { id: "comando", nombre: "Comando" },
  { id: "api", nombre: "Petición API" },
];

export const APLICACIONES_DETECTADAS: AplicacionDetectada[] = [
  { id: "vscode", nombre: "VS Code", nombreCompleto: "Visual Studio Code", inicial: "V" },
  { id: "spotify", nombre: "Spotify", inicial: "S" },
  { id: "explorador", nombre: "Explorador", inicial: "E" },
  { id: "terminal", nombre: "Terminal", inicial: "T" },
  { id: "word", nombre: "Word", inicial: "W" },
  { id: "discord", nombre: "Discord", inicial: "D" },
  { id: "calculadora", nombre: "Calculadora", inicial: "C" },
  { id: "obs", nombre: "OBS Studio", inicial: "O" },
];

export const NAVEGADORES_DETECTADOS: NavegadorDetectado[] = [
  { id: "chrome", nombre: "Chrome" },
  { id: "firefox", nombre: "Firefox" },
  { id: "edge", nombre: "Edge" },
  { id: "brave", nombre: "Brave" },
  { id: "otro", nombre: "Otro…" },
];

export const OPCIONES_SI_ABIERTA = ["Traer al frente", "Abrir otra ventana", "No hacer nada"] as const;

export const URLS_INICIALES = [
  "https://meet.google.com/abc-defg",
  "https://classroom.google.com/c/clase-ia",
];

// ---------------------------------------------------------------- Editor de flujo (lista de pasos)
export const PLANTILLAS_PASO: PlantillaPaso[] = [
  { tipo: "aplicacion", rotulo: "Abrir aplicación", tituloPorDefecto: "Nueva aplicación", detallePorDefecto: "ruta/de/la/aplicacion" },
  { tipo: "enlace", rotulo: "Abrir enlace", tituloPorDefecto: "Nueva página", detallePorDefecto: "https://" },
  { tipo: "teclado", rotulo: "Atajo de teclado", tituloPorDefecto: "Combinación de teclas", detallePorDefecto: "Ctrl + Alt + T" },
  { tipo: "texto", rotulo: "Escribir texto", tituloPorDefecto: "Texto a escribir", detallePorDefecto: "«Escribe aquí»" },
  { tipo: "terminal", rotulo: "Comando de terminal", tituloPorDefecto: "Comando", detallePorDefecto: "echo hola" },
  { tipo: "esperar", rotulo: "Esperar", tituloPorDefecto: "1 segundo", detallePorDefecto: "wait 1000ms" },
  { tipo: "voz", rotulo: "Hablar texto", tituloPorDefecto: "Mensaje en voz alta", detallePorDefecto: "«Listo»" },
];

export const PASOS_INICIALES: PasoFlujo[] = [
  { id: "p1", tipo: "aplicacion", rotulo: "Abrir aplicación", titulo: "Visual Studio Code", detalle: "code ~/proyectos/clase" },
  { id: "p2", tipo: "enlace", rotulo: "Abrir enlace", titulo: "Google Meet en Chrome", detalle: "https://meet.google.com/abc-defg" },
  { id: "p3", tipo: "esperar", rotulo: "Esperar", titulo: "2 segundos", detalle: "wait 2000ms" },
  { id: "p4", tipo: "voz", rotulo: "Hablar texto", titulo: "Avisar que la clase empezó", detalle: "«Ya estamos en la clase»" },
];

export const ICONO_PASO: Record<PasoFlujo["tipo"], NombreIcono> = {
  aplicacion: "ventana",
  enlace: "globo",
  teclado: "teclado",
  texto: "texto",
  terminal: "terminal",
  esperar: "reloj",
  voz: "volumen",
};

// ---------------------------------------------------------------- Editor visual de flujo
export const PLANTILLAS_NODO: PlantillaNodo[] = [
  { id: "gesto", categoria: "Disparador", nombre: "Gesto", icono: "mano" },
  { id: "abrir-app", categoria: "Aplicaciones", nombre: "Abrir aplicación", icono: "ventana" },
  { id: "cerrar-app", categoria: "Aplicaciones", nombre: "Cerrar aplicación", icono: "cerrar" },
  { id: "abrir-url", categoria: "Navegador", nombre: "Abrir URL", icono: "globo" },
  { id: "buscar-web", categoria: "Navegador", nombre: "Buscar en la web", icono: "buscar" },
  { id: "atajo-teclado", categoria: "Teclado", nombre: "Atajo de teclado", icono: "teclado" },
  { id: "escribir", categoria: "Teclado", nombre: "Escribir texto", icono: "texto" },
  { id: "esperar", categoria: "Control", nombre: "Esperar", icono: "reloj" },
  { id: "condicion", categoria: "Control", nombre: "Condición", icono: "rama" },
  { id: "repetir", categoria: "Control", nombre: "Repetir", icono: "repetir" },
  { id: "comando", categoria: "Sistema", nombre: "Comando", icono: "terminal" },
  { id: "peticion-api", categoria: "Sistema", nombre: "Petición API", icono: "globo" },
  { id: "herramienta-mcp", categoria: "Sistema", nombre: "Herramienta MCP", icono: "cuadricula" },
  { id: "agente-ia", categoria: "Sistema", nombre: "Loto", icono: "rayo" },
  { id: "hablar", categoria: "Sistema", nombre: "Hablar texto", icono: "volumen" },
  { id: "notificacion", categoria: "Sistema", nombre: "Notificación", icono: "campana" },
];

export const FLUJO_INICIAL: EstadoFlujo = {
  nodos: [
    { id: "n1", plantilla: "gesto", tipo: "Disparador · gesto", titulo: "Puño giro", x: 174, y: 40 },
    { id: "n2", plantilla: "abrir-app", tipo: "Abrir aplicación", titulo: "VS Code", x: 174, y: 136 },
    { id: "n3", plantilla: "abrir-url", tipo: "Abrir URL", titulo: "Google Meet", x: 174, y: 232 },
    { id: "n4", plantilla: "condicion", tipo: "Condición", titulo: "¿Antes de las 12?", x: 174, y: 328 },
    { id: "n5", plantilla: "hablar", tipo: "Hablar texto", titulo: "«Buenos días»", x: 54, y: 452 },
    { id: "n6", plantilla: "notificacion", tipo: "Notificación", titulo: "Clase de la tarde", x: 294, y: 452 },
  ],
  conexiones: [
    { desde: "n1", hacia: "n2" },
    { desde: "n2", hacia: "n3" },
    { desde: "n3", hacia: "n4" },
    { desde: "n4", hacia: "n5", etiqueta: "Sí" },
    { desde: "n4", hacia: "n6", etiqueta: "No" },
  ],
};
