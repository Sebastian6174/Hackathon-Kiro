// Tarea 2 · spec frontend-app · tipos de dominio de la interfaz (datos de ejemplo del diseño).

export type EstadoSena = "validada" | "pendiente";
export type PestanaBiblioteca = "todas" | "senas" | "atajos";

/** Un mosaico de la Biblioteca: una seña de LSC o el gesto de un atajo personal. */
export interface Mosaico {
  id: string;
  glosa: string;
  subtitulo: string;
  tipo: "sena" | "atajo";
  estado: EstadoSena;
  /** Solo en señas del backend: cuántas validaciones lleva. */
  validaciones?: number;
}

export interface Atajo {
  id: string;
  nombre: string;
  descripcion: string;
  usos: number;
  activo: boolean;
  esFlujo: boolean;
}

export interface Vecino {
  glosa: string;
  similitud: number;
}

export interface EntradaHistorial {
  id: string;
  texto: string;
  hora: string;
}

export type TipoAccion = "aplicacion" | "navegador" | "teclado" | "texto" | "comando" | "api";

export type MetodoApi = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type TipoPaso = "aplicacion" | "enlace" | "teclado" | "texto" | "terminal" | "esperar" | "voz";

export interface PasoFlujo {
  id: string;
  tipo: TipoPaso;
  rotulo: string;
  titulo: string;
  detalle: string;
}

export interface PlantillaPaso {
  tipo: TipoPaso;
  rotulo: string;
  tituloPorDefecto: string;
  detallePorDefecto: string;
}

export interface AplicacionDetectada {
  id: string;
  nombre: string;
  /** Nombre completo para los resúmenes; si falta se usa `nombre`. */
  nombreCompleto?: string;
  inicial: string;
}

export interface NavegadorDetectado {
  id: string;
  nombre: string;
}

export type CategoriaNodo = "Disparador" | "Aplicaciones" | "Navegador" | "Teclado" | "Control" | "Sistema";

export interface PlantillaNodo {
  id: string;
  categoria: CategoriaNodo;
  nombre: string;
  icono: import("./components/icons/Icon").NombreIcono;
}

export interface ConfigNodoFlujo {
  gestoId?: string;
  aplicacion?: string;
  nombreApp?: string;
  argumentos?: string;
  iconoApp?: string | null;
  url?: string;
  navegador?: string;
  ventanaNueva?: boolean;
  incognito?: boolean;
  consulta?: string;
  combinacion?: string;
  texto?: string;
  segundos?: number;
  tipoCondicion?: "hora_antes" | "hora_despues" | "app_abierta";
  hora?: number;
  veces?: number;
  pausaEntreMs?: number;
  comando?: string;
  metodoApi?: MetodoApi;
  cabecerasApi?: string;
  cuerpoApi?: string;
  extraerApi?: string;
  mostrarRespuesta?: boolean;
  mcpServidorId?: string;
  mcpServidorNombre?: string;
  mcpHerramienta?: string;
  mcpArgumentos?: string;
  agenteObjetivo?: string;
  agenteModoSkydive?: boolean;
}

export interface NodoFlujo {
  id: string;
  plantilla: string;
  tipo: string;
  titulo: string;
  x: number;
  y: number;
  config?: ConfigNodoFlujo;
}

export interface ConexionFlujo {
  desde: string;
  hacia: string;
  etiqueta?: "Sí" | "No";
}

export interface EstadoFlujo {
  nodos: NodoFlujo[];
  conexiones: ConexionFlujo[];
}
