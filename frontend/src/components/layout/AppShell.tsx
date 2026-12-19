// Tarea 5 · spec frontend-app · estructura de la app con transición suave entre pantallas y avisos en pantalla.
import { AnimatePresence, motion } from "framer-motion";
import { useLocation, useOutlet } from "react-router-dom";
import { useAppState } from "../../state/AppState";
import { Icon } from "../icons/Icon";
import { MenuLateral } from "./MenuLateral";
import estilos from "./layout.module.css";

export function AppShell() {
  const ubicacion = useLocation();
  const pantalla = useOutlet();
  const { aviso } = useAppState();
  // Cambiar el tipo de acción de "Nuevo atajo" cambia la URL, pero no debe reiniciar la pantalla.
  const claveTransicion = ubicacion.pathname.replace(/^\/atajos\/nuevo\/.*/, "/atajos/nuevo");

  return (
    <div className={estilos.app}>
      <MenuLateral />
      <main className={estilos.principal}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={claveTransicion}
            style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {pantalla}
          </motion.div>
        </AnimatePresence>
      </main>

      <div className={estilos.avisos} aria-live="polite" role="status">
        <AnimatePresence>
          {aviso ? (
            <motion.div
              key={aviso.id}
              className={estilos.aviso}
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
            >
              <Icon nombre="check" tamano={16} />
              {aviso.texto}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
