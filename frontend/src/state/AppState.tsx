// Tarea 5 · spec frontend-app · estado compartido entre pantallas (datos de ejemplo mientras no hay backend).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DATOS_DEMO } from "../data/config";
import { ATAJOS_INICIALES, HISTORIAL_DEMO, MOSAICOS_INICIALES } from "../data/mock";
import { horaCorta } from "../lib/texto";
import type { Atajo, EntradaHistorial, Mosaico } from "../types";

interface EstadoApp {
  mosaicos: Mosaico[];
  atajos: Atajo[];
  historial: EntradaHistorial[];
  modoEscucha: boolean;
  aviso: { id: number; texto: string } | null;
  avisar: (texto: string) => void;
  agregarSena: (glosa: string, significados: string) => void;
  validarSena: (id: string) => void;
  agregarAtajo: (nombre: string, descripcion: string, esFlujo?: boolean) => void;
  alternarAtajo: (id: string) => void;
  agregarHistorial: (texto: string) => void;
  alternarModoEscucha: () => void;
}

const Contexto = createContext<EstadoApp | null>(null);

function crearId(prefijo: string): string {
  return `${prefijo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [mosaicos, setMosaicos] = useState<Mosaico[]>(DATOS_DEMO ? MOSAICOS_INICIALES : []);
  const [atajos, setAtajos] = useState<Atajo[]>(DATOS_DEMO ? ATAJOS_INICIALES : []);
  const [historial, setHistorial] = useState<EntradaHistorial[]>(DATOS_DEMO ? HISTORIAL_DEMO : []);
  const [modoEscucha, setModoEscucha] = useState(true);
  const [aviso, setAviso] = useState<{ id: number; texto: string } | null>(null);
  const temporizadorAviso = useRef<number | null>(null);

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

  const agregarSena = useCallback((glosa: string, significados: string) => {
    const limpia = glosa.trim().toUpperCase();
    if (!limpia) return;
    setMosaicos((previos) => [
      ...previos,
      { id: crearId("sena"), glosa: limpia, subtitulo: "Pendiente de validación", tipo: "sena", estado: "pendiente" },
    ]);
    void significados;
  }, []);

  const validarSena = useCallback((id: string) => {
    setMosaicos((previos) =>
      previos.map((m) => (m.id === id ? { ...m, estado: "validada", subtitulo: m.glosa.toLowerCase() } : m)),
    );
  }, []);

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

  const alternarModoEscucha = useCallback(() => setModoEscucha((v) => !v), []);

  const valor = useMemo<EstadoApp>(
    () => ({
      mosaicos,
      atajos,
      historial,
      modoEscucha,
      aviso,
      avisar,
      agregarSena,
      validarSena,
      agregarAtajo,
      alternarAtajo,
      agregarHistorial,
      alternarModoEscucha,
    }),
    [mosaicos, atajos, historial, modoEscucha, aviso, avisar, agregarSena, validarSena, agregarAtajo, alternarAtajo, agregarHistorial, alternarModoEscucha],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useAppState(): EstadoApp {
  const valor = useContext(Contexto);
  if (!valor) throw new Error("useAppState debe usarse dentro de <AppStateProvider>");
  return valor;
}

