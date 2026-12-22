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
  descripcion: string;
}

const GRUPOS: { id: string; rotulo: string; items: ItemMenu[] }[] = [
  {
    id: "grupo-senas",
    rotulo: "Señas",
    items: [
      {
        ruta: "/registrar",
        nombre: "Registrar seña",
        icono: "registrar",
        descripcion: "Registrar seña: grabar nuevas señas, gestos de atajo o comandos de voz",
      },
      {
        ruta: "/biblioteca",
        nombre: "Biblioteca",
        icono: "biblioteca",
        descripcion: "Biblioteca: ver, oír y administrar tus señas, gestos y comandos de voz",
      },
    ],
  },
  {
    id: "grupo-automatizacion",
    rotulo: "Automatización",
    items: [
      {
        ruta: "/agente",
        nombre: "Loto",
        icono: "loto",
        descripcion: "Loto: asistente de control por voz, pantalla y flujos",
      },
      {
        ruta: "/atajos",
        nombre: "Atajos con gestos",
        icono: "rayo",
        descripcion: "Atajos con gestos: automatizar acciones mediante gestos o voz sin internet",
      },
      {
        ruta: "/flujos",
        nombre: "Flujos",
        icono: "flujos",
        descripcion: "Flujos: editor visual para encadenar acciones y herramientas",
      },
    ],
  },
  {
    id: "grupo-comunicacion",
    rotulo: "Comunicación",
    items: [
      {
        ruta: "/traducir",
        nombre: "Traducir",
        icono: "traducir",
        descripcion: "Traducir: interpretar lengua de señas en vivo y en videollamadas",
      },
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

const EnlaceMenu = memo(function EnlaceMenu({ item, ajustes }: { item: ItemMenu; ajustes?: boolean }) {
  return (
    <NavLink
      to={item.ruta}
      aria-label={item.descripcion}
      title={item.descripcion}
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
  const detalle = detalleCamara(estado, info?.fps ?? null);
  return (
    <div
      className={estilos.camaraEstado}
      role="status"
      aria-live="polite"
      aria-label={`Estado de cámara ${nombre}: ${detalle}`}
    >
      <p className={estilos.camaraNombre} title={nombre}>
        {nombre}
      </p>
      <p className={estilos.camaraDetalle}>{detalle}</p>
    </div>
  );
}

export const MenuLateral = memo(function MenuLateral() {
  return (
    <nav className={estilos.menu} aria-label="Menú principal de Iris">
      <NavLink
        to="/inicio"
        className={estilos.marca}
        style={{ textDecoration: "none" }}
        aria-label="Iris, ir a la página de inicio"
        title="Ir a Inicio"
      >
        <span style={{ display: "flex" }}>
          <LogoIris tamano={28} />
        </span>
        <span className={estilos.marcaTexto}>Iris</span>
      </NavLink>

      <div className={estilos.grupo}>
        <EnlaceMenu
          item={{
            ruta: "/inicio",
            nombre: "Inicio",
            icono: "inicio",
            descripcion: "Inicio: página de bienvenida y resumen general de Iris",
          }}
        />
      </div>

      {GRUPOS.map((grupo) => (
        <div key={grupo.id} className={estilos.grupo} role="group" aria-labelledby={grupo.id}>
          <p id={grupo.id} className={["rotulo", estilos.rotuloGrupo].join(" ")}>
            {grupo.rotulo}
          </p>
          {grupo.items.map((item) => (
            <EnlaceMenu key={item.ruta} item={item} />
          ))}
        </div>
      ))}

      <div className={estilos.espacio} />

      <EstadoCamaraMenu />

      <EnlaceMenu
        item={{
          ruta: "/ajustes",
          nombre: "Ajustes",
          icono: "ajustes",
          descripcion: "Ajustes: preferencias generales, claves API, voz, cámara y conexiones MCP",
        }}
        ajustes
      />
    </nav>
  );
});
