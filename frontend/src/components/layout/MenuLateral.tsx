// Tarea 5 · spec frontend-app · menú lateral optimizado (sin layoutId ni re-renders innecesarios al cambiar cámara).
import { memo } from "react";
import { NavLink } from "react-router-dom";
import { useCamara } from "../../camera/CamaraContext";
import type { EstadoCamara } from "../../camera/useCamera";
import { Icon, type NombreIcono } from "../icons/Icon";
import { LogoIris } from "../icons/LogoIris";
import estilos from "./layout.module.css";

interface ItemMenu {
  ruta: string;
  nombre: string;
  icono: NombreIcono;
}

const GRUPOS: { rotulo: string; items: ItemMenu[] }[] = [
  {
    rotulo: "Señas",
    items: [
      { ruta: "/registrar", nombre: "Registrar seña", icono: "registrar" },
      { ruta: "/biblioteca", nombre: "Biblioteca", icono: "biblioteca" },
    ],
  },
  {
    rotulo: "Automatización",
    items: [
      { ruta: "/agente", nombre: "Loto", icono: "loto" },
      { ruta: "/atajos", nombre: "Atajos con gestos", icono: "rayo" },
      { ruta: "/flujos", nombre: "Flujos", icono: "flujos" },
    ],
  },
  {
    rotulo: "Comunicación",
    items: [{ ruta: "/traducir", nombre: "Traducir", icono: "traducir" }],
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

const EnlaceMenu = memo(function EnlaceMenu({ item, ajustes }: { item: ItemMenu; ajustes?: boolean }) {
  return (
    <NavLink
      to={item.ruta}
      className={({ isActive }) =>
        [estilos.item, isActive ? estilos.itemActivo : "", ajustes ? estilos.itemAjustes : ""].join(" ")
      }
    >
      <span className={estilos.itemContenido}>
        <Icon nombre={item.icono} className={estilos.itemIcono} />
        {item.nombre}
      </span>
    </NavLink>
  );
});

function EstadoCamaraMenu() {
  const { estado, info } = useCamara();
  const nombre = estado === "activa" && info ? info.etiqueta : "Cámara";
  return (
    <div className={estilos.camaraEstado} role="status" aria-live="polite">
      <p className={estilos.camaraNombre} title={nombre}>
        {nombre}
      </p>
      <p className={estilos.camaraDetalle}>{detalleCamara(estado, info?.fps ?? null)}</p>
    </div>
  );
}

export const MenuLateral = memo(function MenuLateral() {
  return (
    <nav className={estilos.menu} aria-label="Menú principal">
      <NavLink to="/inicio" className={estilos.marca} style={{ textDecoration: "none" }}>
        <span style={{ display: "flex" }}>
          <LogoIris tamano={28} />
        </span>
        <span className={estilos.marcaTexto}>Iris</span>
      </NavLink>

      <div className={estilos.grupo}>
        <EnlaceMenu item={{ ruta: "/inicio", nombre: "Inicio", icono: "inicio" }} />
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

      <EstadoCamaraMenu />

      <EnlaceMenu item={{ ruta: "/ajustes", nombre: "Ajustes", icono: "ajustes" }} ajustes />
    </nav>
  );
});
