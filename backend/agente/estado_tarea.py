"""Grafo compacto de ejecución y detector anti-bucle sin costo extra de LLM.

Mantiene un registro determinista en memoria de:
- Sub-objetivos extraídos del pedido del usuario (`hecho`, `activo`, `pendiente`).
- Aristas de acciones ejecutadas con su firma normalizada y delta visual perceptual.
- Detección de repeticiones exactas/cercanas, clics sin cambio y ciclos visuales A → B → A
  (por ejemplo, abrir y cerrar repetidamente el menú «Copiar» en WhatsApp Web).
"""
from __future__ import annotations

import base64
import io
import json
import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Literal

EstadoNodo = Literal["hecho", "activo", "pendiente"]
DeltaPaso = Literal["OK", "CAMBIO", "SIN_CAMBIO", "REVERTIDO", "ERROR", "BLOQUEADO"]

_CONECTORES_PLAN = re.compile(
    r"\s*(?:;|,\s*(?:luego|después|despues|y\s+luego|y\s+después|y\s+despues)?|\b(?:y\s+luego|y\s+después|y\s+despues|luego|después|despues)\b|\s+y\s+(?=(?:copia|copiar|pega|pegar|abre|abrir|escribe|escribir|guarda|guardar|envia|envía|enviar|pon|pone|poner|busca|buscar|dime|resume|cierra|cerrar|ejecuta|ejecutar)(?:lo|la|los|las|me|te|nos)?\b))\s*",
    re.I,
)

_HERRAMIENTAS_VISUALES = frozenset(
    {"clic", "arrastrar", "dibujar_figuras", "dibujar_trazos", "desplazar", "ver_pantalla", "enfocar_ventana"}
)
_HERRAMIENTAS_RECORTE_SOLO_LECTURA = frozenset({"ver_region"})


def _norm(texto: str) -> str:
    sin_tildes = "".join(
        c for c in unicodedata.normalize("NFD", texto.lower()) if unicodedata.category(c) != "Mn"
    )
    return re.sub(r"\s+", " ", sin_tildes).strip()


def extraer_subobjetivos(objetivo: str, max_nodos: int = 5) -> list[str]:
    """Divide una orden compuesta en 1..5 pasos breves usando conectores secuenciales (0 tokens LLM)."""
    limpio = re.sub(r"\s+", " ", (objetivo or "").strip()).strip(". ")
    if not limpio:
        return []
    trozos = [t.strip(" ,.;:") for t in _CONECTORES_PLAN.split(limpio) if t and t.strip(" ,.;:")]
    # Filtra fragmentos diminutos que no representan una acción por sí solos.
    utiles = [t[:44] for t in trozos if len(t) >= 5]
    if not utiles:
        return [limpio[:48]]
    return utiles[:max_nodos]


def huella_visual_jpeg(imagen_b64: str | None) -> tuple[int, ...] | None:
    """Calcula una miniatura 12×9 en escala de grises (~108 bytes) para detectar cambios reales de pantalla."""
    if not imagen_b64:
        return None
    try:
        from PIL import Image

        crudo = base64.b64decode(imagen_b64, validate=False)
        with Image.open(io.BytesIO(crudo)) as img:
            mini = img.convert("L").resize((12, 9))
            return tuple(int(p) for p in mini.getdata())
    except Exception:  # noqa: BLE001
        return None


def diferencia_visual(a: tuple[int, ...] | None, b: tuple[int, ...] | None) -> float | None:
    """Diferencia media absoluta (0..255) entre dos huellas visuales."""
    if a is None or b is None or len(a) != len(b) or not a:
        return None
    return sum(abs(x - y) for x, y in zip(a, b, strict=True)) / len(a)


def firma_accion(nombre: str, args: dict[str, Any]) -> str:
    """Genera una clave normalizada de acción para detectar repeticiones exactas o clics muy cercanos."""
    if nombre == "clic":
        try:
            bx = int(round(float(args.get("x", 0)) / 32.0))
            by = int(round(float(args.get("y", 0)) / 32.0))
        except (TypeError, ValueError):
            bx, by = 0, 0
        boton = str(args.get("boton", "izquierdo")).lower()
        doble = "2x" if args.get("doble") else "1x"
        return f"clic@{bx},{by}:{boton}:{doble}"
    if nombre == "arrastrar":
        try:
            vals = tuple(int(round(float(args.get(k, 0)) / 40.0)) for k in ("x1", "y1", "x2", "y2"))
        except (TypeError, ValueError):
            vals = (0, 0, 0, 0)
        return f"arrastrar@{vals}"
    if nombre in ("abrir_url", "abrir_aplicacion", "enfocar_ventana"):
        clave = str(args.get("url") or args.get("nombre_o_ruta") or args.get("titulo") or "").strip().lower()
        return f"{nombre}:{clave[:60]}"
    if nombre == "presionar_teclas":
        return f"teclas:{str(args.get('combinacion', '')).strip().lower()}"
    if nombre == "desplazar":
        return f"scroll:{str(args.get('direccion', '')).strip().lower()}"
    try:
        resumen = json.dumps(args, sort_keys=True, ensure_ascii=False)[:120]
    except TypeError:
        resumen = str(args)[:120]
    return f"{nombre}:{resumen}"


def etiqueta_corta_accion(nombre: str, args: dict[str, Any]) -> str:
    """Representación ultra-compacta de un paso para el bloque `[GRAFO]`."""
    if nombre == "clic":
        return f"clic({int(float(args.get('x', 0)))},{int(float(args.get('y', 0)))})"
    if nombre == "abrir_url":
        url = str(args.get("url", "")).replace("https://", "").replace("http://", "")
        return f"url({url[:22]})"
    if nombre == "abrir_aplicacion":
        return f"app({str(args.get('nombre_o_ruta', ''))[:16]})"
    if nombre == "enfocar_ventana":
        return f"enfocar({str(args.get('titulo', ''))[:14]})"
    if nombre == "escribir_texto":
        return f"escribir({str(args.get('texto', ''))[:12]})"
    if nombre == "presionar_teclas":
        return f"teclas({str(args.get('combinacion', ''))[:14]})"
    if nombre == "copiar_al_portapapeles":
        return "copiar_clip"
    return nombre[:22]


@dataclass
class AristaPaso:
    paso: int
    nombre: str
    etiqueta: str
    firma: str
    delta: DeltaPaso


@dataclass
class ResultadoRegistroPaso:
    delta: DeltaPaso
    alerta_bucle: str | None = None
    abortar_por_bucle: bool = False
    subir_calidad_visual: bool = False


class GrafoEjecucion:
    """Mantiene el estado compacto del plan y frena bucles repetitivos en tiempo real."""

    def __init__(self, objetivo: str, *, anti_bucle: bool = True) -> None:
        self.objetivo = objetivo
        self.anti_bucle = anti_bucle
        self.nodos: list[tuple[str, EstadoNodo]] = [
            (texto, "activo" if i == 0 else "pendiente")
            for i, texto in enumerate(extraer_subobjetivos(objetivo))
        ]
        self.aristas: list[AristaPaso] = []
        self.conteo_firmas: dict[str, int] = {}
        self.etiqueta_por_firma: dict[str, str] = {}
        self._huellas_recientes: list[tuple[int, ...]] = []
        self._sin_cambio_consecutivos = 0
        self._ciclos_revertidos = 0
        self._avisos_bucle = 0

    def registrar_captura_inicial(self, imagen_b64: str | None) -> None:
        huella = huella_visual_jpeg(imagen_b64)
        if huella is not None:
            self._huellas_recientes = [huella]

    def _avanzar_nodos(self, nombre: str, args: dict[str, Any], delta: DeltaPaso) -> None:
        if delta in ("ERROR", "BLOQUEADO") or not self.nodos:
            return
        resumen_args = _norm(json.dumps(args, ensure_ascii=False))
        marcado = False
        for i, (texto, estado) in enumerate(self.nodos):
            if estado == "hecho":
                continue
            tn = _norm(texto)
            cumple = False
            if nombre in ("abrir_url", "abrir_aplicacion", "enfocar_ventana"):
                claves = [p for p in re.findall(r"[a-z0-9]{4,}", resumen_args) if p not in ("https", "http", "www", "com")]
                if any(k in tn for k in claves) or ("entra" in tn or "abre" in tn or "abrir" in tn):
                    if delta != "ERROR":
                        cumple = True
            elif nombre == "copiar_al_portapapeles" and any(k in tn for k in ("copia", "copiar")):
                cumple = True
            elif nombre == "presionar_teclas":
                comb = _norm(str(args.get("combinacion", "")))
                if "ctrl+c" in comb and any(k in tn for k in ("copia", "copiar")):
                    cumple = True
                if "ctrl+v" in comb and any(k in tn for k in ("pega", "pegar")):
                    cumple = True
            elif nombre == "escribir_texto" and any(k in tn for k in ("escribe", "escribir", "pega", "pegar")):
                cumple = True
            elif nombre.startswith("mcp__") and (
                ("memor" in nombre.lower() and any(k in tn for k in ("memori", "recuerd", "guarda", "anota")))
                or ("browser_navigate" in nombre.lower() and any(k in tn for k in ("entra", "abre", "pagina", "mercadolibre")))
            ):
                cumple = True
            if cumple:
                self.nodos[i] = (texto, "hecho")
                marcado = True
                break
        if marcado:
            ya_hay_activo = False
            for i, (texto, estado) in enumerate(self.nodos):
                if estado == "activo":
                    ya_hay_activo = True
                    break
            if not ya_hay_activo:
                for i, (texto, estado) in enumerate(self.nodos):
                    if estado == "pendiente":
                        self.nodos[i] = (texto, "activo")
                        break

    def registrar_paso(
        self,
        paso_num: int,
        nombre: str,
        args: dict[str, Any],
        *,
        es_error: bool = False,
        bloqueado: bool = False,
        imagen_b64: str | None = None,
    ) -> ResultadoRegistroPaso:
        firma = firma_accion(nombre, args)
        etiqueta = etiqueta_corta_accion(nombre, args)
        self.conteo_firmas[firma] = self.conteo_firmas.get(firma, 0) + 1
        self.etiqueta_por_firma[firma] = etiqueta
        repeticiones = self.conteo_firmas[firma]

        delta: DeltaPaso = "BLOQUEADO" if bloqueado else ("ERROR" if es_error else "OK")
        subir_calidad = False

        if not es_error and not bloqueado and imagen_b64 and nombre not in _HERRAMIENTAS_RECORTE_SOLO_LECTURA:
            nueva = huella_visual_jpeg(imagen_b64)
            if nueva is not None:
                if self._huellas_recientes:
                    diff_prev = diferencia_visual(self._huellas_recientes[-1], nueva)
                    if diff_prev is not None and diff_prev < 2.2:
                        delta = "SIN_CAMBIO"
                    else:
                        # Ciclo A → B → A: volvió al mismo estado visual de hace 2 capturas (ej. menú abierto y cerrado).
                        diff_ciclo = (
                            diferencia_visual(self._huellas_recientes[-2], nueva)
                            if len(self._huellas_recientes) >= 2
                            else None
                        )
                        if diff_ciclo is not None and diff_ciclo < 3.0 and nombre in _HERRAMIENTAS_VISUALES:
                            delta = "REVERTIDO"
                        else:
                            delta = "CAMBIO"
                else:
                    delta = "CAMBIO"
                self._huellas_recientes.append(nueva)
                if len(self._huellas_recientes) > 4:
                    del self._huellas_recientes[0]

        if delta == "SIN_CAMBIO" and nombre in _HERRAMIENTAS_VISUALES:
            self._sin_cambio_consecutivos += 1
            subir_calidad = True
        elif delta == "REVERTIDO":
            self._ciclos_revertidos += 1
            self._sin_cambio_consecutivos = 0
            subir_calidad = True
        elif delta == "CAMBIO":
            self._sin_cambio_consecutivos = 0
        elif nombre not in _HERRAMIENTAS_VISUALES and delta == "OK":
            self._sin_cambio_consecutivos = 0

        self.aristas.append(AristaPaso(paso=paso_num, nombre=nombre, etiqueta=etiqueta, firma=firma, delta=delta))
        self._avanzar_nodos(nombre, args, delta)

        alerta: str | None = None
        abortar = False

        if self.anti_bucle:
            if delta == "REVERTIDO":
                self._avisos_bucle += 1
                subir_calidad = True
                if self._ciclos_revertidos >= 2:
                    abortar = True
                else:
                    alerta = (
                        "[ALERTA BUCLE] La pantalla volvió al estado anterior (posible menú abierto y cerrado). "
                        "NO repitas el mismo clic: usa teclado (flechas/Enter/Ctrl+C/Ctrl+V), lectura DOM o enfoca otra ventana."
                    )
            elif repeticiones >= 2 and nombre in ("clic", "abrir_url", "abrir_aplicacion", "enfocar_ventana", "presionar_teclas"):
                self._avisos_bucle += 1
                subir_calidad = True
                if repeticiones >= 3 and nombre in ("clic", "abrir_url", "abrir_aplicacion"):
                    abortar = True
                else:
                    alerta = (
                        f"[ALERTA BUCLE] Ya intentaste {etiqueta} {repeticiones} veces. "
                        "Cambia de estrategia (teclado, otra coordenada verificada o herramienta distinta)."
                    )
            elif self._sin_cambio_consecutivos >= 2:
                self._avisos_bucle += 1
                subir_calidad = True
                if self._sin_cambio_consecutivos >= 3:
                    abortar = True
                else:
                    alerta = (
                        "[ALERTA BUCLE] 2 acciones visuales seguidas sin cambios en pantalla. "
                        "Usa teclado (Ctrl+C, Tab, Enter) o verifica que la ventana correcta tenga el foco."
                    )

        return ResultadoRegistroPaso(
            delta=delta,
            alerta_bucle=alerta,
            abortar_por_bucle=abortar,
            subir_calidad_visual=subir_calidad,
        )

    def resumen_compacto(self) -> str:
        """Resumen de ~45–80 tokens del plan y últimos pasos para evitar repeticiones."""
        simbolos = {"hecho": "✓", "activo": "→", "pendiente": "·"}
        plan_txt = " | ".join(f"{simbolos[e]} {t}" for t, e in self.nodos)
        ultimos = " | ".join(f"{a.paso}.{a.etiqueta}={a.delta}" for a in self.aristas[-6:])
        repetidas = [
            self.etiqueta_por_firma[f]
            for f, n in self.conteo_firmas.items()
            if n >= 2
        ]
        lineas = [f"[GRAFO] Plan: {plan_txt}"]
        if ultimos:
            lineas.append(f"Hecho: {ultimos}")
        if repetidas:
            lineas.append(f"Evita repetir: {', '.join(repetidas[:5])}")
        return "\n".join(lineas)

    def mensaje_parada_bucle(self) -> str:
        hechos = [t for t, e in self.nodos if e == "hecho"]
        pendientes = [t for t, e in self.nodos if e != "hecho"]
        ultima = self.aristas[-1].etiqueta if self.aristas else "la última acción"
        partes = [f"Me detuve para evitar repetir acciones sin progreso en {ultima}."]
        if hechos:
            partes.append(f"Alcancé a completar: {', '.join(hechos)}.")
        if pendientes:
            partes.append(f"Quedó pendiente: {pendientes[0]}. Puedes guiarme o intentarlo con Playwright/teclado.")
        return " ".join(partes)
