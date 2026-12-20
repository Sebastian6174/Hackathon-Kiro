// Tareas 5 y 15 · spec frontend-app · estado compartido entre pantallas, incluyendo escucha global de cámara y voz.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DATOS_DEMO } from "../data/config";
import { ATAJOS_INICIALES, HISTORIAL_DEMO, MOSAICOS_INICIALES } from "../data/mock";
import { listarComandosVoz } from "../lib/comandosVoz";
import {
  guardarHotkeys,
  HOTKEYS_POR_DEFECTO,
  leerHotkeys,
  type HotkeysGlobales,
} from "../lib/hotkeys";
import { horaCorta } from "../lib/texto";
import type { Atajo, EntradaHistorial, Mosaico } from "../types";

interface EstadoApp {
  mosaicos: Mosaico[];
  atajos: Atajo[];
  historial: EntradaHistorial[];
  modoEscucha: boolean;
  escuchaVoz: boolean;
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
