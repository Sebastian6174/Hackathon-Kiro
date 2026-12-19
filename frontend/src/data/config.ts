// Tarea 2 · spec frontend-app · interruptor de los datos de ejemplo.
// Por defecto la app arranca vacía. Con VITE_DATOS_DEMO=true en frontend/.env se cargan los datos de data/mock.ts.
export const DATOS_DEMO: boolean = import.meta.env.VITE_DATOS_DEMO === "true";
