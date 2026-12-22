"""Herramientas avanzadas nativas para Loto:
- Dibujo preciso: formas geométricas en Paint (`dibujar_figuras`) y creación de PNG nítidos con Pillow (`crear_dibujo_imagen`).
- Programación y archivos: listar, leer, escribir, editar, buscar y ejecutar comandos en carpeta de proyecto.
- Productividad Windows: portapapeles (leer / copiar y pegar) y enfoque/maximizado de ventanas.
"""
from __future__ import annotations

import math
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from backend.agente import pantalla_windows, seguridad_agente

_IGNORAR_CARPETAS = {
    ".git",
    "node_modules",
    "__pycache__",
    ".venv",
    "venv",
    "dist",
    "build",
    "target",
    ".pytest_cache",
    ".mypy_cache",
}


def _resolver_ruta(ruta: str) -> Path:
    limpia = ruta.strip().strip('"').strip("'")
    if not limpia:
        raise ValueError("La ruta no puede estar vacía.")
    expandida = os.path.expandvars(os.path.expanduser(limpia))
    p = Path(expandida)
    if not p.is_absolute():
        p = Path.cwd() / p
    resuelta = p.resolve()
    seguridad_agente.validar_ruta_segura(resuelta)
    return resuelta


# ───────────── Programación y Archivos ─────────────
def listar_carpeta(ruta: str = ".", profundidad: int = 2, max_items: int = 120) -> str:
    base = _resolver_ruta(ruta)
    if not base.exists():
        raise FileNotFoundError(f"No existe la carpeta: {base}")
    if not base.is_dir():
        return f"«{base}» es un archivo ({base.stat().st_size} bytes)."

    prof = max(1, min(4, int(profundidad)))
    lineas: list[str] = [f"Contenido de {base}:"]

    def _recorrer(actual: Path, nivel: int) -> None:
        if len(lineas) >= max_items + 1:
            return
        try:
            entradas = sorted(actual.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
        except PermissionError:
            return
        for item in entradas:
            if len(lineas) >= max_items + 1:
                return
            if item.name in _IGNORAR_CARPETAS:
                continue
            sangria = "  " * nivel
            if item.is_dir():
                lineas.append(f"{sangria}[DIR] {item.name}/")
                if nivel < prof:
                    _recorrer(item, nivel + 1)
            else:
                tam = item.stat().st_size
                lineas.append(f"{sangria}{item.name} ({tam} B)")

    _recorrer(base, 1)
    if len(lineas) > max_items:
        lineas.append("… (lista recortada)")
    return "\n".join(lineas)


def leer_archivo(ruta: str, linea_inicio: int = 1, linea_fin: int = 200) -> str:
    p = _resolver_ruta(ruta)
    if not p.is_file():
        raise FileNotFoundError(f"No se encontró el archivo: {p}")
    contenido = p.read_text(encoding="utf-8", errors="replace")
    todas = contenido.splitlines()
    ini = max(1, int(linea_inicio))
    fin = max(ini, min(len(todas), int(linea_fin)))
    if not todas:
        return f"{p} (archivo vacío)"
    bloque = [f"{i}: {todas[i - 1]}" for i in range(ini, fin + 1)]
    cabecera = f"{p} (líneas {ini}-{fin} de {len(todas)}):"
    texto = cabecera + "\n" + "\n".join(bloque)
    return texto[:6000]


def escribir_archivo(ruta: str, contenido: str) -> str:
    p = _resolver_ruta(ruta)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(contenido, encoding="utf-8")
    return f"Archivo guardado: {p} ({len(contenido)} caracteres)."


def editar_archivo(ruta: str, buscar: str, reemplazar: str) -> str:
    p = _resolver_ruta(ruta)
    if not p.is_file():
        raise FileNotFoundError(f"No se encontró el archivo: {p}")
    if not buscar:
        raise ValueError("El texto a buscar no puede estar vacío.")
    actual = p.read_text(encoding="utf-8", errors="replace")
    ocurrencias = actual.count(buscar)
    if ocurrencias == 0:
        raise ValueError(f"No se encontró el fragmento exacto en {p.name}. Lee el archivo antes de editarlo.")
    nuevo = actual.replace(buscar, reemplazar, 1)
    p.write_text(nuevo, encoding="utf-8")
    extra = f" (había {ocurrencias} coincidencias; se reemplazó la primera)" if ocurrencias > 1 else ""
    return f"Archivo editado: {p}{extra}."


def buscar_en_archivos(carpeta: str, texto: str, extension: str = "") -> str:
    base = _resolver_ruta(carpeta)
    if not base.is_dir():
        raise FileNotFoundError(f"Carpeta no encontrada: {base}")
    aguja = texto.strip()
    if not aguja:
        raise ValueError("Indica el texto a buscar.")
    aguja_baja = aguja.lower()
    ext = extension.strip().lower()
    if ext and not ext.startswith("."):
        ext = "." + ext

    hallazgos: list[str] = []
    archivos_revisados = 0
    for raiz, dirs, archivos in os.walk(base):
        dirs[:] = [d for d in dirs if d not in _IGNORAR_CARPETAS]
        for nombre in archivos:
            if ext and not nombre.lower().endswith(ext):
                continue
            archivos_revisados += 1
            if archivos_revisados > 400:
                break
            ruta_arch = Path(raiz) / nombre
            try:
                if ruta_arch.stat().st_size > 512_000:
                    continue
                lineas = ruta_arch.read_text(encoding="utf-8", errors="ignore").splitlines()
            except OSError:
                continue
            rel = ruta_arch.relative_to(base)
            for idx, lin in enumerate(lineas, start=1):
                if aguja_baja in lin.lower():
                    hallazgos.append(f"{rel}:{idx}: {lin.strip()[:140]}")
                    if len(hallazgos) >= 40:
                        return "\n".join(hallazgos) + "\n… (más coincidencias omitidas)"
    if not hallazgos:
        return f"Sin coincidencias de «{aguja}» en {base}."
    return "\n".join(hallazgos)


def _matar_arbol_proceso(pid: int) -> None:
    if sys.platform == "win32":
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(pid)],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=5,
                creationflags=flags,
                check=False,
            )
        except Exception:  # noqa: BLE001
            pass


def ejecutar_en_carpeta(comando: str, carpeta: str = ".") -> str:
    cmd = comando.strip()
    if not cmd:
        raise ValueError("Indica el comando a ejecutar.")
    seguridad_agente.exigir_comando_no_bloqueado(cmd)
    cwd = _resolver_ruta(carpeta)
    if not cwd.is_dir():
        raise FileNotFoundError(f"La carpeta de trabajo no existe: {cwd}")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.Popen(
        ["powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", cmd],
        cwd=str(cwd),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        creationflags=flags,
    )
    try:
        salida, error = proc.communicate(timeout=18)
    except subprocess.TimeoutExpired:
        _matar_arbol_proceso(proc.pid)
        try:
            proc.kill()
        except OSError:
            pass
        return (
            "El comando oculto superó 18 s y se detuvo (probablemente espera entrada `input()` o abrió una ventana). "
            "Si el usuario quiere verlo o interactuar con él, usa `abrir_terminal_con_comando`."
        )
    salida_limpia = (salida or "").strip()
    error_limpio = (error or "").strip()
    texto = salida_limpia if salida_limpia else error_limpio
    if not texto:
        texto = f"Comando terminado en {cwd} (código {proc.returncode})."
    return f"[código {proc.returncode}] {texto[:2400]}"


def abrir_terminal_con_comando(comando: str, carpeta: str = ".") -> str:
    """Abre una ventana visible de PowerShell en la carpeta indicada y ejecuta el comando sin bloquear a Loto."""
    cmd = comando.strip()
    if not cmd:
        raise ValueError("Indica el comando a ejecutar en la terminal.")
    seguridad_agente.exigir_comando_no_bloqueado(cmd)
    cwd = _resolver_ruta(carpeta)
    if not cwd.is_dir():
        raise FileNotFoundError(f"La carpeta de trabajo no existe: {cwd}")
    if sys.platform != "win32":
        raise RuntimeError("Abrir terminal visible solo está implementado en Windows.")

    create_new_console = getattr(subprocess, "CREATE_NEW_CONSOLE", 0x00000010)
    subprocess.Popen(
        ["powershell", "-NoProfile", "-NoExit", "-Command", cmd],
        cwd=str(cwd),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=create_new_console,
        close_fds=True,
    )
    return f"Terminal visible abierta en {cwd} ejecutando: {cmd}"


# ───────────── Portapapeles y Ventanas (Windows) ─────────────
def leer_portapapeles() -> str:
    if sys.platform != "win32":
        raise RuntimeError("El portapapeles nativo solo está disponible en Windows.")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    res = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Raw"],
        capture_output=True,
        text=True,
        timeout=5,
        creationflags=flags,
    )
    texto = (res.stdout or "").strip()
    return texto[:3000] if texto else "(Portapapeles vacío)"


def copiar_al_portapapeles(texto: str, pegar: bool = False) -> str:
    if sys.platform != "win32":
        raise RuntimeError("El portapapeles nativo solo está disponible en Windows.")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", "Set-Clipboard -Value ([Console]::In.ReadToEnd())"],
        input=texto,
        text=True,
        encoding="utf-8",
        timeout=5,
        creationflags=flags,
        check=True,
    )
    if pegar:
        time.sleep(0.08)
        pantalla_windows.enviar_combinacion("Ctrl+V")
        return f"Copiado ({len(texto)} caracteres) y pegado con Ctrl+V."
    return f"Texto copiado al portapapeles ({len(texto)} caracteres)."


def enfocar_ventana(titulo: str, maximizar: bool = False) -> str:
    if sys.platform != "win32":
        raise RuntimeError("El control de ventanas solo está disponible en Windows.")
    aguja = titulo.strip().lower()
    if not aguja:
        raise ValueError("Indica parte del título de la ventana.")
    import win32con  # type: ignore[import-untyped]
    import win32gui  # type: ignore[import-untyped]

    encontrada: list[tuple[int, str]] = []

    def _cb(hwnd: int, _: object) -> None:
        if not win32gui.IsWindowVisible(hwnd):
            return
        t = str(win32gui.GetWindowText(hwnd) or "").strip()
        if t and aguja in t.lower():
            encontrada.append((hwnd, t))

    win32gui.EnumWindows(_cb, None)
    if not encontrada:
        abiertas = ", ".join(pantalla_windows.listar_ventanas_visibles(8))
        return f"No encontré ninguna ventana con «{titulo}». Abiertas: {abiertas}"

    hwnd, nombre = encontrada[0]
    try:
        if maximizar:
            win32gui.ShowWindow(hwnd, win32con.SW_MAXIMIZE)
        else:
            win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
        win32gui.SetForegroundWindow(hwnd)
    except Exception:  # noqa: BLE001
        pass
    return f"Ventana enfocada: «{nombre}»" + (" (maximizada)." if maximizar else ".")


# ───────────── Dibujo geométrico en Paint + Generación PNG nítida ─────────────
def generar_puntos_figura(fig: dict[str, Any]) -> list[list[float]]:
    """Convierte una figura geométrica en coordenadas normalizadas (0..1000) a un trazo suave de puntos [x, y]."""
    tipo = str(fig.get("tipo") or "").strip().lower()

    if tipo in ("circulo", "círculo", "ovalo", "óvalo", "elipse"):
        cx = float(fig.get("cx", fig.get("x", 500)))
        cy = float(fig.get("cy", fig.get("y", 500)))
        rx = float(fig.get("rx", fig.get("radio", 120)))
        ry = float(fig.get("ry", fig.get("radio", rx)))
        pasos = max(12, min(48, int(fig.get("pasos", 28))))
        return [
            [cx + rx * math.cos(2 * math.pi * i / pasos), cy + ry * math.sin(2 * math.pi * i / pasos)]
            for i in range(pasos + 1)
        ]

    if tipo == "arco":
        cx = float(fig.get("cx", fig.get("x", 500)))
        cy = float(fig.get("cy", fig.get("y", 500)))
        rx = float(fig.get("rx", fig.get("radio", 80)))
        ry = float(fig.get("ry", fig.get("radio", rx)))
        ini_g = float(fig.get("angulo_inicio", 20))
        fin_g = float(fig.get("angulo_fin", 160))
        pasos = max(8, min(36, int(fig.get("pasos", 18))))
        return [
            [
                cx + rx * math.cos(math.radians(ini_g + (fin_g - ini_g) * i / pasos)),
                cy + ry * math.sin(math.radians(ini_g + (fin_g - ini_g) * i / pasos)),
            ]
            for i in range(pasos + 1)
        ]

    if tipo in ("rectangulo", "rectángulo", "cuadrado"):
        x = float(fig.get("x", 350))
        y = float(fig.get("y", 350))
        w = float(fig.get("ancho", 200))
        h = float(fig.get("alto", w))
        return [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]

    if tipo in ("triangulo", "triángulo"):
        cx = float(fig.get("cx", fig.get("x", 500)))
        cy = float(fig.get("cy", fig.get("y", 450)))
        w = float(fig.get("ancho", 180))
        h = float(fig.get("alto", 150))
        return [[cx, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2], [cx, cy - h / 2]]

    if tipo == "estrella":
        cx = float(fig.get("cx", fig.get("x", 500)))
        cy = float(fig.get("cy", fig.get("y", 500)))
        r_ext = float(fig.get("radio", 100))
        r_int = r_ext * 0.42
        puntas = max(4, min(10, int(fig.get("puntas", 5))))
        pts: list[list[float]] = []
        for i in range(puntas * 2 + 1):
            ang = math.radians(-90 + i * (180.0 / puntas))
            r = r_ext if i % 2 == 0 else r_int
            pts.append([cx + r * math.cos(ang), cy + r * math.sin(ang)])
        return pts

    if tipo in ("linea", "línea"):
        return [
            [float(fig.get("x1", 300)), float(fig.get("y1", 500))],
            [float(fig.get("x2", 700)), float(fig.get("y2", 500))],
        ]

    if tipo == "punto":
        cx = float(fig.get("cx", fig.get("x", 500)))
        cy = float(fig.get("cy", fig.get("y", 500)))
        r = float(fig.get("radio", 8))
        return [[cx + r * math.cos(2 * math.pi * i / 8), cy + r * math.sin(2 * math.pi * i / 8)] for i in range(9)]

    return []


def dibujar_figuras_en_lienzo(figuras: list[dict[str, Any]]) -> str:
    """Convierte figuras geométricas precisas a trazos suaves y las dibuja de una vez con el lápiz activo."""
    trazos = [pts for f in figuras if isinstance(f, dict) and (pts := generar_puntos_figura(f))]
    if not trazos:
        raise ValueError("No se encontraron figuras válidas para dibujar.")
    return pantalla_windows.dibujar_trazos(trazos)


def crear_dibujo_imagen(
    nombre_o_ruta: str = "dibujo_loto.png",
    ancho: int = 800,
    alto: int = 600,
    fondo: str = "#FFFFFF",
    elementos: list[dict[str, Any]] | None = None,
    abrir_en_paint: bool = True,
) -> str:
    """Crea una imagen PNG limpia y precisa con colores, rellenos, formas y texto, y opcionalmente la abre en Paint."""
    w = max(128, min(2048, int(ancho)))
    h = max(128, min(2048, int(alto)))
    img = Image.new("RGB", (w, h), color=fondo or "#FFFFFF")
    draw = ImageDraw.Draw(img)

    for el in (elementos or [])[:80]:
        if not isinstance(el, dict):
            continue
        tipo = str(el.get("tipo") or "").strip().lower()
        relleno = el.get("relleno") or None
        borde = el.get("borde") or ("#111111" if not relleno else None)
        grosor = max(1, min(30, int(el.get("grosor", 4))))

        if tipo in ("circulo", "círculo", "elipse", "ovalo", "óvalo"):
            cx = float(el.get("cx", el.get("x", w / 2)))
            cy = float(el.get("cy", el.get("y", h / 2)))
            rx = float(el.get("rx", el.get("radio", 80)))
            ry = float(el.get("ry", el.get("radio", rx)))
            draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=relleno, outline=borde, width=grosor)
        elif tipo in ("rectangulo", "rectángulo", "cuadrado"):
            x = float(el.get("x", 100))
            y = float(el.get("y", 100))
            rw = float(el.get("ancho", 160))
            rh = float(el.get("alto", rw))
            draw.rectangle([x, y, x + rw, y + rh], fill=relleno, outline=borde, width=grosor)
        elif tipo == "arco":
            cx = float(el.get("cx", el.get("x", w / 2)))
            cy = float(el.get("cy", el.get("y", h / 2)))
            rx = float(el.get("rx", el.get("radio", 60)))
            ry = float(el.get("ry", el.get("radio", rx)))
            ini = float(el.get("angulo_inicio", 20))
            fin = float(el.get("angulo_fin", 160))
            draw.arc([cx - rx, cy - ry, cx + rx, cy + ry], start=ini, end=fin, fill=borde or relleno or "#111111", width=grosor)
        elif tipo in ("linea", "línea"):
            draw.line(
                [(float(el.get("x1", 0)), float(el.get("y1", 0))), (float(el.get("x2", w)), float(el.get("y2", h)))],
                fill=borde or relleno or "#111111",
                width=grosor,
            )
        elif tipo in ("poligono", "polígono", "triangulo", "triángulo"):
            pts_raw = el.get("puntos")
            if isinstance(pts_raw, list) and len(pts_raw) >= 3:
                pts = [(float(p[0]), float(p[1])) for p in pts_raw if isinstance(p, (list, tuple)) and len(p) >= 2]
                if len(pts) >= 3:
                    draw.polygon(pts, fill=relleno, outline=borde, width=grosor)
        elif tipo == "texto":
            txt = str(el.get("texto") or "")
            tx = float(el.get("x", 40))
            ty = float(el.get("y", 40))
            tam = max(10, min(120, int(el.get("tamano", 28))))
            try:
                fuente = ImageFont.truetype("segoeui.ttf", tam)
            except OSError:
                fuente = ImageFont.load_default()
            draw.text((tx, ty), txt, fill=relleno or borde or "#111111", font=fuente)

    limpio = nombre_o_ruta.strip() or "dibujo_loto.png"
    if not limpio.lower().endswith(".png"):
        limpio += ".png"
    p_in = Path(os.path.expandvars(os.path.expanduser(limpio)))
    if not p_in.is_absolute():
        escritorio = Path.home() / "Desktop"
        if not escritorio.exists():
            escritorio = Path.home() / "OneDrive" / "Desktop"
        destino = (escritorio if escritorio.exists() else Path.home()) / limpio
    else:
        destino = p_in

    destino.parent.mkdir(parents=True, exist_ok=True)
    img.save(destino, format="PNG")

    if abrir_en_paint and sys.platform == "win32":
        pantalla_windows.abrir_aplicacion_sistema("mspaint", f'"{destino}"')
        return f"Dibujo PNG creado en {destino} y abierto en Paint."
    return f"Dibujo PNG creado en {destino}."
