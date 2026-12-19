// Persona 1 · Frontend · spec frontend-app
// Tarea 3.1. Una sola cámara compartida por toda la app: las pantallas la piden y la sueltan; el menú lateral muestra su estado.
import { createContext, useContext, type ReactNode } from "react";
import { useCamera, type CamaraControl } from "./useCamera";

const Contexto = createContext<CamaraControl | null>(null);

export function CamaraProvider({ children }: { children: ReactNode }) {
  const control = useCamera();
  return <Contexto.Provider value={control}>{children}</Contexto.Provider>;
}

export function useCamara(): CamaraControl {
  const valor = useContext(Contexto);
  if (!valor) throw new Error("useCamara debe usarse dentro de <CamaraProvider>");
  return valor;
}
