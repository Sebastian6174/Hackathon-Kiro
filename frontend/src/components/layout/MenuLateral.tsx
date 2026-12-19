// Tarea 5 · spec frontend-app · menú lateral del diseño (variantes "Activo=traducir … flujo").
import { motion } from "framer-motion";
import { NavLink } from "react-router-dom";
import { useCamara } from "../../camera/CamaraContext";
import type { EstadoCamara } from "../../camera/useCamera";
import { Icon, type NombreIcono } from "../icons/Icon";
import estilos from "./layout.module.css";

interface ItemMenu {
  ruta: string;
  nombre: string;
  icono: NombreIcono;
}

const GRUPOS: { rotulo: string; items: ItemMenu[] }[] = [
  {
    rotulo: "Traducción",
    items: [
      { ruta: "/traducir", nombre: "Traducir", icono: "traducir" },
      { ruta: "/registrar", nombre: "Registrar seña", icono: "registrar" },
      { ruta: "/biblioteca", nombre: "Biblioteca", icono: "biblioteca" },
    ],
  },
  {
    rotulo: "Automatización",
    items: [
      { ruta: "/atajos", nombre: "Atajos con gestos", icono: "rayo" },
      { ruta: "/flujos", nombre: "Flujos", icono: "flujos" },
    ],
  },
];

function detalleCamara(estado: EstadoCamara, fps: number | null): string {
  switch (estado) {
    case "activa":
      return fps ? `${fps} fps · lista` : "lista";
    case "solicitando":
      return "abriendo…";
    case "negada":
      return "sin permiso";
    case "sin-camara":
      return "no encontrada";
    case "error":
      return "con problemas";
    default:
      return "apagada";
  }
}

function EnlaceMenu({ item, ajustes }: { item: ItemMenu; ajustes?: boolean }) {
  return (
    <NavLink
      to={item.ruta}
      className={({ isActive }) =>
        [estilos.item, isActive ? estilos.itemActivo : "", ajustes ? estilos.itemAjustes : ""].join(" ")
      }
    >
      {({ isActive }) => (
        <>
          {isActive ? (
            <motion.span
              layoutId="menu-fondo-activo"
              className={estilos.itemFondo}
              transition={{ type: "spring", stiffness: 520, damping: 40 }}
            />
          ) : null}
          <span className={estilos.itemContenido}>
            <Icon nombre={item.icono} className={estilos.itemIcono} />
            {item.nombre}
          </span>
        </>
      )}
    </NavLink>
  );
}

export function MenuLateral() {
  const { estado, info } = useCamara();
  const nombre = estado === "activa" && info ? info.etiqueta : "Cámara";

  return (
    <nav className={estilos.menu} aria-label="Menú principal">
      <div className={estilos.marca}>
        <motion.span whileHover={{ rotate: [0, -12, 10, -6, 0] }} transition={{ duration: 0.6 }} style={{ display: "flex" }}>
          <Icon nombre="marca" tamano={28} />
        </motion.span>
        <span className={estilos.marcaTexto}>Señas Vivas</span>
      </div>

      {GRUPOS.map((grupo) => (
        <div key={grupo.rotulo} className={estilos.grupo}>
          <p className={["rotulo", estilos.rotuloGrupo].join(" ")}>{grupo.rotulo}</p>
          {grupo.items.map((item) => (
            <EnlaceMenu key={item.ruta} item={item} />
          ))}
        </div>
      ))}

      <div className={estilos.espacio} />

      <div className={estilos.camaraEstado} role="status" aria-live="polite">
        <p className={estilos.camaraNombre} title={nombre}>
          {nombre}
        </p>
        <p className={estilos.camaraDetalle}>{detalleCamara(estado, info?.fps ?? null)}</p>
      </div>

      <EnlaceMenu item={{ ruta: "/ajustes", nombre: "Ajustes", icono: "ajustes" }} ajustes />
    </nav>
  );
}
