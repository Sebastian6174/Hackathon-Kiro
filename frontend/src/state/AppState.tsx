// Tareas 5 y 15 · spec frontend-app · estado compartido entre pantallas, incluyendo escucha global de cámara y voz.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DATOS_DEMO } from "../data/config";
import { ATAJOS_INICIALES, HISTORIAL_DEMO, MOSAICOS_INICIALES } from "../data/mock";
import type { CalidadCamaraVirtual } from "../lib/camaraVirtual";
import { listarComandosVoz } from "../lib/comandosVoz";
import {
  guardarHotkeys,
  HOTKEYS_POR_DEFECTO,
  leerHotkeys,
  type HotkeysGlobales,
} from "../lib/hotkeys";
import {
  FILTROS_CAMARA_DEFECTO,
  filtrosDesdePreset,
  type FiltrosCamara,
  type PresetCamara,
} from "../camera/filtrosCamara";
import { horaCorta } from "../lib/texto";
import type { NivelFiltroRuido } from "../lib/voskVoz";
import {
  configurarSalidaVideollamada,
  configurarVozSalida,
  VOCES_SALIDA,
  type VelocidadVoz,
} from "../speech/speak";
import type { Atajo, EntradaHistorial, Mosaico } from "../types";

interface EstadoApp {
  mosaicos: Mosaico[];
  atajos: Atajo[];
  historial: EntradaHistorial[];
  modoEscucha: boolean;
  escuchaVoz: boolean;
  filtrarRuido: boolean;
  nivelFiltroRuido: NivelFiltroRuido;
  modoVideollamada: boolean;
  salidaVideollamadaId: string;
  salidaVideollamadaNombre: string;
  escucharEnParlantes: boolean;
  autoHablarVideollamada: boolean;
  camaraVirtualActiva: boolean;
  camaraVirtualSubtitulos: boolean;
  camaraVirtualPuntos: boolean;
  camaraVirtualCalidad: CalidadCamaraVirtual;
  vozSalida: string;
  velocidadVoz: VelocidadVoz;
  filtrosCamara: FiltrosCamara;
  nivelMicro: number;
  parcialVoz: string;
  ultimaVoz: string;
  aviso: { id: number; texto: string } | null;
  avisar: (texto: string) => void;
  agregarAtajo: (nombre: string, descripcion: string, esFlujo?: boolean) => void;
  alternarAtajo: (id: string) => void;
  agregarHistorial: (texto: string) => void;
  alternarModoEscucha: () => void;
  setModoEscucha: (activo: boolean) => void;
  alternarEscuchaVoz: () => void;
  setEscuchaVoz: (activo: boolean) => void;
  setFiltrarRuido: (activo: boolean) => void;
  alternarFiltrarRuido: () => void;
  setNivelFiltroRuido: (nivel: NivelFiltroRuido) => void;
  setModoVideollamada: (activo: boolean) => void;
  alternarModoVideollamada: () => void;
  elegirSalidaVideollamada: (id: string, nombre: string) => void;
  setEscucharEnParlantes: (activo: boolean) => void;
  setAutoHablarVideollamada: (activo: boolean) => void;
  setCamaraVirtualActiva: (activo: boolean) => void;
  setCamaraVirtualSubtitulos: (activo: boolean) => void;
  setCamaraVirtualPuntos: (activo: boolean) => void;
  setCamaraVirtualCalidad: (calidad: CalidadCamaraVirtual) => void;
  setVozSalida: (vozId: string) => void;
  setVelocidadVoz: (velocidad: VelocidadVoz) => void;
  aplicarPresetCamara: (preset: Exclude<PresetCamara, "personalizado">) => void;
  actualizarFiltroCamara: (campo: "brillo" | "contraste" | "saturacion", valor: number) => void;
  restablecerFiltrosCamara: () => void;
  setNivelMicro: (nivel: number) => void;
  setParcialVoz: (texto: string) => void;
  setUltimaVoz: (texto: string) => void;
  silenciarVozPor: (ms: number) => void;
  estaVozSilenciada: () => boolean;
  hotkeys: HotkeysGlobales;
  actualizarHotkey: (campo: keyof HotkeysGlobales, combinacion: string) => void;
  restablecerHotkeys: () => void;
}

const Contexto = createContext<EstadoApp | null>(null);

const CLAVE_MODO_ESCUCHA = "senas-vivas.modo-escucha.v1";
const CLAVE_ESCUCHA_VOZ = "senas-vivas.escucha-voz.v1";
const CLAVE_FILTRAR_RUIDO = "senas-vivas.filtrar-ruido.v1";
const CLAVE_NIVEL_RUIDO = "senas-vivas.nivel-ruido.v1";
const CLAVE_MODO_VIDEOLLAMADA = "senas-vivas.modo-videollamada.v1";
const CLAVE_SALIDA_VIDEOLLAMADA_ID = "senas-vivas.salida-videollamada-id.v1";
const CLAVE_SALIDA_VIDEOLLAMADA_NOMBRE = "senas-vivas.salida-videollamada-nombre.v1";
const CLAVE_ESCUCHAR_PARLANTES = "senas-vivas.escuchar-parlantes.v1";
const CLAVE_AUTO_HABLAR_LLAMADA = "senas-vivas.auto-hablar-llamada.v1";
const CLAVE_CAM_VIRTUAL_ACTIVA = "senas-vivas.cam-virtual-activa.v1";
const CLAVE_CAM_VIRTUAL_SUBS = "senas-vivas.cam-virtual-subs.v1";
const CLAVE_CAM_VIRTUAL_PUNTOS = "senas-vivas.cam-virtual-puntos.v1";
const CLAVE_CAM_VIRTUAL_CALIDAD = "senas-vivas.cam-virtual-calidad.v1";

function leerCalidadCamVirtual(): CalidadCamaraVirtual {
  const v = leerTexto(CLAVE_CAM_VIRTUAL_CALIDAD, "balanceada");
  if (v === "fluida" || v === "balanceada" || v === "hd") return v;
  return "balanceada";
}
const CLAVE_VOZ_SALIDA = "senas-vivas.voz-salida.v1";
const CLAVE_VELOCIDAD_VOZ = "senas-vivas.velocidad-voz.v1";
const CLAVE_FILTROS_CAMARA = "senas-vivas.filtros-camara.v1";

function leerVozSalida(): string {
  const guardada = leerTexto(CLAVE_VOZ_SALIDA, "");
  return VOCES_SALIDA.some((v) => v.id === guardada) ? guardada : VOCES_SALIDA[0]!.id;
}

function leerVelocidadVoz(): VelocidadVoz {
  const v = leerTexto(CLAVE_VELOCIDAD_VOZ, "+0%");
  if (v === "-15%" || v === "-10%" || v === "+0%" || v === "+10%" || v === "+20%") return v;
  return "+0%";
}

function leerFiltrosCamara(): FiltrosCamara {
  try {
    const crudo = window.localStorage.getItem(CLAVE_FILTROS_CAMARA);
    if (!crudo) return FILTROS_CAMARA_DEFECTO;
    const p = JSON.parse(crudo) as Partial<FiltrosCamara>;
    return {
      preset: p.preset ?? "natural",
      brillo: typeof p.brillo === "number" ? Math.max(70, Math.min(160, p.brillo)) : 100,
      contraste: typeof p.contraste === "number" ? Math.max(80, Math.min(150, p.contraste)) : 100,
      saturacion: typeof p.saturacion === "number" ? Math.max(70, Math.min(150, p.saturacion)) : 100,
    };
  } catch {
    return FILTROS_CAMARA_DEFECTO;
  }
}

function guardarFiltrosCamara(f: FiltrosCamara): void {
  try {
    window.localStorage.setItem(CLAVE_FILTROS_CAMARA, JSON.stringify(f));
  } catch {
    /* ignorar */
  }
}

function leerTexto(clave: string, defecto = ""): string {
  try {
    return window.localStorage.getItem(clave) ?? defecto;
  } catch {
    return defecto;
  }
}

function guardarTexto(clave: string, valor: string): void {
  try {
    window.localStorage.setItem(clave, valor);
  } catch {
    /* ignorar */
  }
}

function leerNivelRuido(): NivelFiltroRuido {
  try {
    const v = window.localStorage.getItem(CLAVE_NIVEL_RUIDO);
    if (v === "suave" || v === "medio" || v === "fuerte") return v;
  } catch {
    /* ignorar */
  }
  return "medio";
}

function crearId(prefijo: string): string {
  return `${prefijo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function leerBool(clave: string, defecto: boolean): boolean {
  try {
    const v = window.localStorage.getItem(clave);
    if (v === "false") return false;
    if (v === "true") return true;
  } catch {
    /* ignorar */
  }
  return defecto;
}

function guardarBool(clave: string, valor: boolean): void {
  try {
    window.localStorage.setItem(clave, String(valor));
  } catch {
    /* ignorar */
  }
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [mosaicos, setMosaicos] = useState<Mosaico[]>(DATOS_DEMO ? MOSAICOS_INICIALES.filter((m) => m.tipo === "atajo") : []);
  const [atajos, setAtajos] = useState<Atajo[]>(DATOS_DEMO ? ATAJOS_INICIALES : []);
  const [historial, setHistorial] = useState<EntradaHistorial[]>(DATOS_DEMO ? HISTORIAL_DEMO : []);
  const [modoEscucha, setModoEscuchaEstado] = useState<boolean>(() => leerBool(CLAVE_MODO_ESCUCHA, true));
  const [escuchaVoz, setEscuchaVozEstado] = useState<boolean>(() =>
    leerBool(CLAVE_ESCUCHA_VOZ, listarComandosVoz().length > 0),
  );
  const [filtrarRuido, setFiltrarRuidoEstado] = useState<boolean>(() => leerBool(CLAVE_FILTRAR_RUIDO, true));
  const [nivelFiltroRuido, setNivelFiltroRuidoEstado] = useState<NivelFiltroRuido>(leerNivelRuido);
  const [modoVideollamada, setModoVideollamadaEstado] = useState<boolean>(() => leerBool(CLAVE_MODO_VIDEOLLAMADA, false));
  const [salidaVideollamadaId, setSalidaVideollamadaId] = useState<string>(() => leerTexto(CLAVE_SALIDA_VIDEOLLAMADA_ID, ""));
  const [salidaVideollamadaNombre, setSalidaVideollamadaNombre] = useState<string>(() =>
    leerTexto(CLAVE_SALIDA_VIDEOLLAMADA_NOMBRE, ""),
  );
  const [escucharEnParlantes, setEscucharEnParlantesEstado] = useState<boolean>(() => leerBool(CLAVE_ESCUCHAR_PARLANTES, true));
  const [autoHablarVideollamada, setAutoHablarVideollamadaEstado] = useState<boolean>(() =>
    leerBool(CLAVE_AUTO_HABLAR_LLAMADA, true),
  );
  const [camaraVirtualActiva, setCamaraVirtualActivaEstado] = useState<boolean>(() =>
    leerBool(CLAVE_CAM_VIRTUAL_ACTIVA, false),
  );
  const [camaraVirtualSubtitulos, setCamaraVirtualSubtitulosEstado] = useState<boolean>(() =>
    leerBool(CLAVE_CAM_VIRTUAL_SUBS, true),
  );
  const [camaraVirtualPuntos, setCamaraVirtualPuntosEstado] = useState<boolean>(() =>
    leerBool(CLAVE_CAM_VIRTUAL_PUNTOS, false),
  );
  const [camaraVirtualCalidad, setCamaraVirtualCalidadEstado] = useState<CalidadCamaraVirtual>(leerCalidadCamVirtual);
  const [vozSalida, setVozSalidaEstado] = useState<string>(leerVozSalida);
  const [velocidadVoz, setVelocidadVozEstado] = useState<VelocidadVoz>(leerVelocidadVoz);
  const [filtrosCamara, setFiltrosCamara] = useState<FiltrosCamara>(leerFiltrosCamara);
  const [nivelMicro, setNivelMicro] = useState(0);
  const [parcialVoz, setParcialVoz] = useState("");
  const [ultimaVoz, setUltimaVoz] = useState("");
  const [hotkeys, setHotkeys] = useState<HotkeysGlobales>(leerHotkeys);
  const [aviso, setAviso] = useState<{ id: number; texto: string } | null>(null);
  const temporizadorAviso = useRef<number | null>(null);
  const silenciarVozHastaRef = useRef<number>(0);

  const avisar = useCallback((texto: string) => {
    if (temporizadorAviso.current !== null) window.clearTimeout(temporizadorAviso.current);
    setAviso({ id: Date.now(), texto });
    temporizadorAviso.current = window.setTimeout(() => setAviso(null), 2400);
  }, []);

  useEffect(
    () => () => {
      if (temporizadorAviso.current !== null) window.clearTimeout(temporizadorAviso.current);
    },
    [],
  );

  const agregarAtajo = useCallback((nombre: string, descripcion: string, esFlujo = false) => {
    const id = crearId("atajo");
    setAtajos((previos) => [...previos, { id, nombre, descripcion, usos: 0, activo: true, esFlujo }]);
    setMosaicos((previos) => [
      ...previos,
      { id, glosa: nombre.toUpperCase(), subtitulo: descripcion, tipo: "atajo", estado: "validada" },
    ]);
  }, []);

  const alternarAtajo = useCallback((id: string) => {
    setAtajos((previos) => previos.map((a) => (a.id === id ? { ...a, activo: !a.activo } : a)));
  }, []);

  const agregarHistorial = useCallback((texto: string) => {
    setHistorial((previos) => [{ id: crearId("h"), texto, hora: horaCorta() }, ...previos].slice(0, 6));
  }, []);

  const setModoEscucha = useCallback((activo: boolean) => {
    setModoEscuchaEstado(activo);
    guardarBool(CLAVE_MODO_ESCUCHA, activo);
  }, []);

  const alternarModoEscucha = useCallback(() => {
    setModoEscuchaEstado((v) => {
      const proximo = !v;
      guardarBool(CLAVE_MODO_ESCUCHA, proximo);
      return proximo;
    });
  }, []);

  const setEscuchaVoz = useCallback((activo: boolean) => {
    setEscuchaVozEstado(activo);
    guardarBool(CLAVE_ESCUCHA_VOZ, activo);
  }, []);

  const alternarEscuchaVoz = useCallback(() => {
    setEscuchaVozEstado((v) => {
      const proximo = !v;
      guardarBool(CLAVE_ESCUCHA_VOZ, proximo);
      return proximo;
    });
  }, []);

  const setFiltrarRuido = useCallback((activo: boolean) => {
    setFiltrarRuidoEstado(activo);
    guardarBool(CLAVE_FILTRAR_RUIDO, activo);
  }, []);

  const alternarFiltrarRuido = useCallback(() => {
    setFiltrarRuidoEstado((v) => {
      const proximo = !v;
      guardarBool(CLAVE_FILTRAR_RUIDO, proximo);
      return proximo;
    });
  }, []);

  const setNivelFiltroRuido = useCallback((nivel: NivelFiltroRuido) => {
    setNivelFiltroRuidoEstado(nivel);
    try {
      window.localStorage.setItem(CLAVE_NIVEL_RUIDO, nivel);
    } catch {
      /* ignorar */
    }
  }, []);

  const setModoVideollamada = useCallback((activo: boolean) => {
    setModoVideollamadaEstado(activo);
    guardarBool(CLAVE_MODO_VIDEOLLAMADA, activo);
  }, []);

  const alternarModoVideollamada = useCallback(() => {
    setModoVideollamadaEstado((v) => {
      const proximo = !v;
      guardarBool(CLAVE_MODO_VIDEOLLAMADA, proximo);
      return proximo;
    });
  }, []);

  const elegirSalidaVideollamada = useCallback((id: string, nombre: string) => {
    setSalidaVideollamadaId(id);
    setSalidaVideollamadaNombre(nombre);
    guardarTexto(CLAVE_SALIDA_VIDEOLLAMADA_ID, id);
    guardarTexto(CLAVE_SALIDA_VIDEOLLAMADA_NOMBRE, nombre);
  }, []);

  const setEscucharEnParlantes = useCallback((activo: boolean) => {
    setEscucharEnParlantesEstado(activo);
    guardarBool(CLAVE_ESCUCHAR_PARLANTES, activo);
  }, []);

  const setAutoHablarVideollamada = useCallback((activo: boolean) => {
    setAutoHablarVideollamadaEstado(activo);
    guardarBool(CLAVE_AUTO_HABLAR_LLAMADA, activo);
  }, []);

  const setCamaraVirtualActiva = useCallback((activo: boolean) => {
    setCamaraVirtualActivaEstado(activo);
    guardarBool(CLAVE_CAM_VIRTUAL_ACTIVA, activo);
  }, []);

  const setCamaraVirtualSubtitulos = useCallback((activo: boolean) => {
    setCamaraVirtualSubtitulosEstado(activo);
    guardarBool(CLAVE_CAM_VIRTUAL_SUBS, activo);
  }, []);

  const setCamaraVirtualPuntos = useCallback((activo: boolean) => {
    setCamaraVirtualPuntosEstado(activo);
    guardarBool(CLAVE_CAM_VIRTUAL_PUNTOS, activo);
  }, []);

  const setCamaraVirtualCalidad = useCallback((calidad: CalidadCamaraVirtual) => {
    setCamaraVirtualCalidadEstado(calidad);
    guardarTexto(CLAVE_CAM_VIRTUAL_CALIDAD, calidad);
  }, []);

  const setVozSalida = useCallback((vozId: string) => {
    setVozSalidaEstado(vozId);
    guardarTexto(CLAVE_VOZ_SALIDA, vozId);
  }, []);

  const setVelocidadVoz = useCallback((velocidad: VelocidadVoz) => {
    setVelocidadVozEstado(velocidad);
    guardarTexto(CLAVE_VELOCIDAD_VOZ, velocidad);
  }, []);

  const aplicarPresetCamara = useCallback((preset: Exclude<PresetCamara, "personalizado">) => {
    const siguiente = filtrosDesdePreset(preset);
    setFiltrosCamara(siguiente);
    guardarFiltrosCamara(siguiente);
  }, []);

  const actualizarFiltroCamara = useCallback((campo: "brillo" | "contraste" | "saturacion", valor: number) => {
    setFiltrosCamara((prev) => {
      const siguiente: FiltrosCamara = { ...prev, preset: "personalizado", [campo]: valor };
      guardarFiltrosCamara(siguiente);
      return siguiente;
    });
  }, []);

  const restablecerFiltrosCamara = useCallback(() => {
    setFiltrosCamara(FILTROS_CAMARA_DEFECTO);
    guardarFiltrosCamara(FILTROS_CAMARA_DEFECTO);
  }, []);

  // Sincroniza la voz neural y velocidad elegidas hacia el motor de voz (speak.ts).
  useEffect(() => {
    configurarVozSalida({ voz: vozSalida, velocidad: velocidadVoz });
  }, [vozSalida, velocidadVoz]);

  // Sincroniza el enrutamiento del micrófono virtual hacia el motor de voz (speak.ts).
  useEffect(() => {
    configurarSalidaVideollamada({
      activa: modoVideollamada,
      dispositivoId: salidaVideollamadaId,
      escucharEnParlantes,
    });
  }, [modoVideollamada, salidaVideollamadaId, escucharEnParlantes]);

  const silenciarVozPor = useCallback((ms: number) => {
    silenciarVozHastaRef.current = Date.now() + ms;
  }, []);

  const estaVozSilenciada = useCallback(() => Date.now() < silenciarVozHastaRef.current, []);

  const actualizarHotkey = useCallback((campo: keyof HotkeysGlobales, combinacion: string) => {
    setHotkeys((prev) => {
      const siguiente = { ...prev, [campo]: combinacion };
      guardarHotkeys(siguiente);
      return siguiente;
    });
  }, []);

  const restablecerHotkeys = useCallback(() => {
    const base = { ...HOTKEYS_POR_DEFECTO };
    setHotkeys(base);
    guardarHotkeys(base);
  }, []);

  const valor = useMemo<EstadoApp>(
    () => ({
      mosaicos,
      atajos,
      historial,
      modoEscucha,
      escuchaVoz,
      filtrarRuido,
      nivelFiltroRuido,
      modoVideollamada,
      salidaVideollamadaId,
      salidaVideollamadaNombre,
      escucharEnParlantes,
      autoHablarVideollamada,
      camaraVirtualActiva,
      camaraVirtualSubtitulos,
      camaraVirtualPuntos,
      camaraVirtualCalidad,
      vozSalida,
      velocidadVoz,
      filtrosCamara,
      nivelMicro,
      parcialVoz,
      ultimaVoz,
      aviso,
      avisar,
      agregarAtajo,
      alternarAtajo,
      agregarHistorial,
      alternarModoEscucha,
      setModoEscucha,
      alternarEscuchaVoz,
      setEscuchaVoz,
      setFiltrarRuido,
      alternarFiltrarRuido,
      setNivelFiltroRuido,
      setModoVideollamada,
      alternarModoVideollamada,
      elegirSalidaVideollamada,
      setEscucharEnParlantes,
      setAutoHablarVideollamada,
      setCamaraVirtualActiva,
      setCamaraVirtualSubtitulos,
      setCamaraVirtualPuntos,
      setCamaraVirtualCalidad,
      setVozSalida,
      setVelocidadVoz,
      aplicarPresetCamara,
      actualizarFiltroCamara,
      restablecerFiltrosCamara,
      setNivelMicro,
      setParcialVoz,
      setUltimaVoz,
      silenciarVozPor,
      estaVozSilenciada,
      hotkeys,
      actualizarHotkey,
      restablecerHotkeys,
    }),
    [
      mosaicos,
      atajos,
      historial,
      modoEscucha,
      escuchaVoz,
      filtrarRuido,
      nivelFiltroRuido,
      modoVideollamada,
      salidaVideollamadaId,
      salidaVideollamadaNombre,
      escucharEnParlantes,
      autoHablarVideollamada,
      camaraVirtualActiva,
      camaraVirtualSubtitulos,
      camaraVirtualPuntos,
      camaraVirtualCalidad,
      vozSalida,
      velocidadVoz,
      filtrosCamara,
      nivelMicro,
      parcialVoz,
      ultimaVoz,
      aviso,
      avisar,
      agregarAtajo,
      alternarAtajo,
      agregarHistorial,
      alternarModoEscucha,
      setModoEscucha,
      alternarEscuchaVoz,
      setEscuchaVoz,
      setFiltrarRuido,
      alternarFiltrarRuido,
      setNivelFiltroRuido,
      setModoVideollamada,
      alternarModoVideollamada,
      elegirSalidaVideollamada,
      setEscucharEnParlantes,
      setAutoHablarVideollamada,
      setCamaraVirtualActiva,
      setCamaraVirtualSubtitulos,
      setCamaraVirtualPuntos,
      setCamaraVirtualCalidad,
      setVozSalida,
      setVelocidadVoz,
      aplicarPresetCamara,
      actualizarFiltroCamara,
      restablecerFiltrosCamara,
      silenciarVozPor,
      estaVozSilenciada,
      hotkeys,
      actualizarHotkey,
      restablecerHotkeys,
    ],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useAppState(): EstadoApp {
  const valor = useContext(Contexto);
  if (!valor) throw new Error("useAppState debe usarse dentro de <AppStateProvider>");
  return valor;
}
