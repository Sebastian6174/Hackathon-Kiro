"""Control nativo de pantalla, mouse y teclado en Windows para el Modo Skydive (Computer Use)."""
from __future__ import annotations

import base64
import ctypes
import io
import subprocess
import sys
import time
import webbrowser
from dataclasses import dataclass

from PIL import Image

# Códigos Win32 para SendInput
_INPUT_MOUSE = 0
_INPUT_KEYBOARD = 1
_MOUSEEVENTF_LEFTDOWN = 0x0002
_MOUSEEVENTF_LEFTUP = 0x0004
_MOUSEEVENTF_RIGHTDOWN = 0x0008
_MOUSEEVENTF_RIGHTUP = 0x0010
_MOUSEEVENTF_MIDDLEDOWN = 0x0020
_MOUSEEVENTF_MIDDLEUP = 0x0040
_MOUSEEVENTF_WHEEL = 0x0800
_KEYEVENTF_KEYUP = 0x0002
_KEYEVENTF_UNICODE = 0x0004
_VK_ESCAPE = 0x1B

_VK_MAP: dict[str, int] = {
    "ctrl": 0x11,
    "control": 0x11,
    "alt": 0x12,
    "shift": 0x10,
    "win": 0x5B,
    "meta": 0x5B,
    "super": 0x5B,
    "enter": 0x0D,
    "return": 0x0D,
    "tab": 0x09,
    "esc": 0x1B,
    "escape": 0x1B,
    "space": 0x20,
    "espacio": 0x20,
    "backspace": 0x08,
    "delete": 0x2E,
    "del": 0x2E,
    "up": 0x26,
    "arriba": 0x26,
    "down": 0x28,
    "abajo": 0x28,
    "left": 0x25,
    "izquierda": 0x25,
    "right": 0x27,
    "derecha": 0x27,
    "home": 0x24,
    "end": 0x23,
    "pageup": 0x21,
    "pagedown": 0x22,
    "f1": 0x70,
    "f2": 0x71,
    "f3": 0x72,
    "f4": 0x73,
    "f5": 0x74,
    "f6": 0x75,
    "f7": 0x76,
    "f8": 0x77,
    "f9": 0x78,
    "f10": 0x79,
    "f11": 0x7A,
    "f12": 0x7B,
}


class _MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", ctypes.c_long),
        ("dy", ctypes.c_long),
        ("mouseData", ctypes.c_ulong),
        ("dwFlags", ctypes.c_ulong),
        ("time", ctypes.c_ulong),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
    ]


class _KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", ctypes.c_ushort),
        ("wScan", ctypes.c_ushort),
        ("dwFlags", ctypes.c_ulong),
        ("time", ctypes.c_ulong),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [("mi", _MOUSEINPUT), ("ki", _KEYBDINPUT)]


class _INPUT(ctypes.Structure):
    _fields_ = [("type", ctypes.c_ulong), ("union", _INPUT_UNION)]


_dpi_configurado = False


def _asegurar_dpi_windows() -> None:
    global _dpi_configurado
    if _dpi_configurado or sys.platform != "win32":
        return
    _dpi_configurado = True
    try:
        # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception:  # noqa: BLE001
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:  # noqa: BLE001
            pass


def tecla_escape_presionada() -> bool:
    """Detecta en tiempo real si el usuario pulsó Esc como parada de emergencia del Modo Skydive."""
    if sys.platform != "win32":
        return False
    try:
        return bool(ctypes.windll.user32.GetAsyncKeyState(_VK_ESCAPE) & 0x8000)
    except Exception:  # noqa: BLE001
        return False


def resolucion_pantalla() -> tuple[int, int]:
    _asegurar_dpi_windows()
    if sys.platform == "win32":
        try:
            u32 = ctypes.windll.user32
            return int(u32.GetSystemMetrics(0)), int(u32.GetSystemMetrics(1))
        except Exception:  # noqa: BLE001
            pass
    return 1920, 1080


def ventana_activa_titulo() -> str:
    if sys.platform != "win32":
        return ""
    try:
        import win32gui  # type: ignore[import-untyped]

        hwnd = win32gui.GetForegroundWindow()
        return str(win32gui.GetWindowText(hwnd) or "").strip()
    except Exception:  # noqa: BLE001
        return ""


def listar_ventanas_visibles(limite: int = 12) -> list[str]:
    if sys.platform != "win32":
        return []
    try:
        import win32gui  # type: ignore[import-untyped]

        titulos: list[str] = []

        def _cb(hwnd: int, _: object) -> None:
            if not win32gui.IsWindowVisible(hwnd):
                return
            t = str(win32gui.GetWindowText(hwnd) or "").strip()
            if t and t not in titulos and len(titulos) < limite:
                titulos.append(t)

        win32gui.EnumWindows(_cb, None)
        return titulos
    except Exception:  # noqa: BLE001
        return []


@dataclass
class CapturaPantalla:
    jpeg_b64: str
    ancho_real: int
    alto_real: int
    ancho_imagen: int
    alto_imagen: int
    ventana_activa: str
    ventanas_abiertas: list[str]


# Ventanas sensibles cuya captura se enmascara automáticamente para proteger privacidad/PII (ISO 27001 A.5.34 / A.8.11).
_VENTANAS_SENSIBLES: tuple[str, ...] = (
    "bitwarden",
    "1password",
    "keepass",
    "lastpass",
    "dashlane",
    "proton pass",
    "inprivate",
    "incógnito",
    "incognito",
    "navegación privada",
    "private browsing",
    "administrador de credenciales",
    "credential manager",
)


def es_ventana_sensible(titulo: str) -> bool:
    """Detecta gestores de contraseñas o ventanas privadas donde no debe capturarse la pantalla."""
    bajo = (titulo or "").strip().lower()
    if not bajo:
        return False
    return any(clave in bajo for clave in _VENTANAS_SENSIBLES)


def capturar_pantalla_jpeg(max_ancho: int = 1280, calidad: int = 70) -> CapturaPantalla:
    """Captura el monitor principal en ~20 ms con mss y devuelve JPEG base64 + contexto de ventanas.

    Si la ventana activa es un gestor de contraseñas o ventana privada/incógnito, sustituye la imagen
    por un lienzo neutro protegido para evitar filtrar credenciales a modelos externos.
    """
    _asegurar_dpi_windows()
    ventana_actual = ventana_activa_titulo()
    ventanas = listar_ventanas_visibles(10)

    if es_ventana_sensible(ventana_actual):
        ancho_real, alto_real = resolucion_pantalla()
        ancho_img = min(ancho_real, max_ancho)
        alto_img = max(1, int(round(alto_real * (ancho_img / max(1, ancho_real)))))
        img = Image.new("RGB", (ancho_img, alto_img), (16, 18, 24))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=calidad, optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return CapturaPantalla(
            jpeg_b64=b64,
            ancho_real=ancho_real,
            alto_real=alto_real,
            ancho_imagen=ancho_img,
            alto_imagen=alto_img,
            ventana_activa=f"{ventana_actual} [protegida]",
            ventanas_abiertas=[v for v in ventanas if not es_ventana_sensible(v)],
        )

    import mss  # type: ignore[import-untyped]

    with mss.mss() as sct:
        monitor = sct.monitors[1] if len(sct.monitors) > 1 else sct.monitors[0]
        raw = sct.grab(monitor)
        img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")

    ancho_real, alto_real = img.size
    if ancho_real > max_ancho:
        escala = max_ancho / ancho_real
        nuevo_alto = max(1, int(round(alto_real * escala)))
        img = img.resize((max_ancho, nuevo_alto), Image.Resampling.BILINEAR)

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=calidad, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return CapturaPantalla(
        jpeg_b64=b64,
        ancho_real=ancho_real,
        alto_real=alto_real,
        ancho_imagen=img.size[0],
        alto_imagen=img.size[1],
        ventana_activa=ventana_actual,
        ventanas_abiertas=ventanas,
    )


def _normalizar_caja_region(
    x1_norm: float,
    y1_norm: float,
    x2_norm: float,
    y2_norm: float,
    min_lado: float = 40.0,
) -> tuple[float, float, float, float]:
    """Ordena y acota una caja en coordenadas normalizadas 0..1000 garantizando un tamaño mínimo útil."""
    xa = max(0.0, min(1000.0, float(x1_norm)))
    xb = max(0.0, min(1000.0, float(x2_norm)))
    ya = max(0.0, min(1000.0, float(y1_norm)))
    yb = max(0.0, min(1000.0, float(y2_norm)))
    x1, x2 = (xa, xb) if xa <= xb else (xb, xa)
    y1, y2 = (ya, yb) if ya <= yb else (yb, ya)
    if x2 - x1 < min_lado:
        cx = (x1 + x2) * 0.5
        x1 = max(0.0, min(1000.0 - min_lado, cx - min_lado * 0.5))
        x2 = x1 + min_lado
    if y2 - y1 < min_lado:
        cy = (y1 + y2) * 0.5
        y1 = max(0.0, min(1000.0 - min_lado, cy - min_lado * 0.5))
        y2 = y1 + min_lado
    return x1, y1, x2, y2


def _dibujar_regla_global(
    img: Image.Image,
    x1_norm: float,
    y1_norm: float,
    x2_norm: float,
    y2_norm: float,
) -> None:
    """Pinta marcas sutiles con coordenadas globales 0..1000 en los bordes para que los clics no se pierdan."""
    try:
        from PIL import ImageDraw

        draw = ImageDraw.Draw(img)
        w, h = img.size
        # Borde sutil indicador de recorte
        draw.rectangle((0, 0, w - 1, h - 1), outline=(215, 255, 63), width=1)
        for frac in (0.0, 0.25, 0.5, 0.75):
            gx = int(round(x1_norm + (x2_norm - x1_norm) * frac))
            px = int(round(w * frac))
            if 2 <= px <= w - 34:
                draw.rectangle((px, 1, px + 30, 13), fill=(14, 16, 20))
                draw.text((px + 2, 2), str(gx), fill=(215, 255, 63))
            gy = int(round(y1_norm + (y2_norm - y1_norm) * frac))
            py = int(round(h * frac))
            if 16 <= py <= h - 16:
                draw.rectangle((1, py, 31, py + 12), fill=(14, 16, 20))
                draw.text((3, py + 1), str(gy), fill=(215, 255, 63))
    except Exception:  # noqa: BLE001
        pass


def capturar_region_jpeg(
    x1_norm: float,
    y1_norm: float,
    x2_norm: float,
    y2_norm: float,
    *,
    max_ancho: int = 800,
    calidad: int = 76,
    dibujar_regla: bool = True,
) -> tuple[CapturaPantalla, tuple[int, int, int, int]]:
    """Captura un recorte 1:1 de una región (0..1000) con regla de coordenadas globales y protección de privacidad."""
    _asegurar_dpi_windows()
    x1, y1, x2, y2 = _normalizar_caja_region(x1_norm, y1_norm, x2_norm, y2_norm)
    caja_norm = (round(x1), round(y1), round(x2), round(y2))
    ventana_actual = ventana_activa_titulo()
    ventanas = listar_ventanas_visibles(10)

    if es_ventana_sensible(ventana_actual):
        ancho_real, alto_real = resolucion_pantalla()
        img = Image.new("RGB", (min(max_ancho, 640), 360), (16, 18, 24))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=calidad, optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return (
            CapturaPantalla(
                jpeg_b64=b64,
                ancho_real=ancho_real,
                alto_real=alto_real,
                ancho_imagen=img.size[0],
                alto_imagen=img.size[1],
                ventana_activa=f"{ventana_actual} [protegida]",
                ventanas_abiertas=[v for v in ventanas if not es_ventana_sensible(v)],
            ),
            caja_norm,
        )

    import mss  # type: ignore[import-untyped]

    with mss.mss() as sct:
        monitor = sct.monitors[1] if len(sct.monitors) > 1 else sct.monitors[0]
        mon_w, mon_h = int(monitor["width"]), int(monitor["height"])
        left = int(monitor["left"]) + int(round((x1 / 1000.0) * mon_w))
        top = int(monitor["top"]) + int(round((y1 / 1000.0) * mon_h))
        right = int(monitor["left"]) + int(round((x2 / 1000.0) * mon_w))
        bottom = int(monitor["top"]) + int(round((y2 / 1000.0) * mon_h))
        width = max(16, right - left)
        height = max(16, bottom - top)
        raw = sct.grab({"left": left, "top": top, "width": width, "height": height})
        img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")

    if img.size[0] > max_ancho:
        escala = max_ancho / img.size[0]
        nuevo_alto = max(1, int(round(img.size[1] * escala)))
        img = img.resize((max_ancho, nuevo_alto), Image.Resampling.LANCZOS)

    if dibujar_regla:
        _dibujar_regla_global(img, x1, y1, x2, y2)

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=calidad, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return (
        CapturaPantalla(
            jpeg_b64=b64,
            ancho_real=mon_w,
            alto_real=mon_h,
            ancho_imagen=img.size[0],
            alto_imagen=img.size[1],
            ventana_activa=ventana_actual,
            ventanas_abiertas=ventanas,
        ),
        caja_norm,
    )


def calcular_caja_alrededor_clic(
    x_norm: float,
    y_norm: float,
    *,
    ancho_px: int = 620,
    alto_px: int = 460,
    resolucion: tuple[int, int] | None = None,
) -> tuple[float, float, float, float]:
    """Calcula una caja 0..1000 centrada en el clic para ver menús y controles en resolución 1:1."""
    mon_w, mon_h = resolucion or resolucion_pantalla()
    mon_w = max(320, int(mon_w))
    mon_h = max(240, int(mon_h))
    ancho_n = min(1000.0, max(160.0, (ancho_px / mon_w) * 1000.0))
    alto_n = min(1000.0, max(160.0, (alto_px / mon_h) * 1000.0))
    cx = max(0.0, min(1000.0, float(x_norm)))
    cy = max(0.0, min(1000.0, float(y_norm)))
    x1 = max(0.0, min(1000.0 - ancho_n, cx - ancho_n * 0.5))
    y1 = max(0.0, min(1000.0 - alto_n, cy - alto_n * 0.5))
    return _normalizar_caja_region(x1, y1, x1 + ancho_n, y1 + alto_n)


def capturar_alrededor_clic_jpeg(
    x_norm: float,
    y_norm: float,
    *,
    ancho_px: int = 620,
    alto_px: int = 460,
    calidad: int = 76,
) -> tuple[CapturaPantalla, tuple[int, int, int, int]]:
    """Recorte automático 1:1 alrededor del cursor tras un clic, con regla global 0..1000."""
    x1, y1, x2, y2 = calcular_caja_alrededor_clic(
        x_norm,
        y_norm,
        ancho_px=ancho_px,
        alto_px=alto_px,
    )
    return capturar_region_jpeg(
        x1,
        y1,
        x2,
        y2,
        max_ancho=ancho_px,
        calidad=calidad,
        dibujar_regla=True,
    )


def ventana_activa_rect_norm() -> tuple[float, float, float, float] | None:
    """Devuelve el rectángulo (0..1000) de la ventana activa si es una ventana útil no maximizada."""
    if sys.platform != "win32":
        return None
    try:
        import win32gui  # type: ignore[import-untyped]

        hwnd = win32gui.GetForegroundWindow()
        if not hwnd or not win32gui.IsWindowVisible(hwnd) or win32gui.IsIconic(hwnd):
            return None
        clase = str(win32gui.GetClassName(hwnd) or "").strip()
        if clase in ("Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"):
            return None
        left, top, right, bottom = win32gui.GetWindowRect(hwnd)
        mon_w, mon_h = resolucion_pantalla()
        if mon_w <= 0 or mon_h <= 0:
            return None
        # Recortar al monitor principal (0..mon_w, 0..mon_h)
        cl = max(0, min(mon_w, left))
        ct = max(0, min(mon_h, top))
        cr = max(0, min(mon_w, right))
        cb = max(0, min(mon_h, bottom))
        w = cr - cl
        h = cb - ct
        if w < 140 or h < 90:
            return None
        # Si ya ocupa casi toda la pantalla (>=94%), capturar pantalla completa directamente
        if (w * h) >= int(mon_w * mon_h * 0.94):
            return None
        return _normalizar_caja_region(
            (cl / mon_w) * 1000.0,
            (ct / mon_h) * 1000.0,
            (cr / mon_w) * 1000.0,
            (cb / mon_h) * 1000.0,
        )
    except Exception:  # noqa: BLE001
        return None


def capturar_ventana_activa_jpeg(
    max_ancho: int = 960,
    calidad: int = 70,
) -> tuple[CapturaPantalla, tuple[int, int, int, int] | None]:
    """Captura solo la ventana activa (ignorando barra de tareas y fondo) si no ocupa toda la pantalla."""
    rect = ventana_activa_rect_norm()
    if rect is None:
        return capturar_pantalla_jpeg(max_ancho=max_ancho, calidad=calidad), None
    x1, y1, x2, y2 = rect
    cap, caja = capturar_region_jpeg(
        x1,
        y1,
        x2,
        y2,
        max_ancho=max_ancho,
        calidad=calidad,
        dibujar_regla=True,
    )
    return cap, caja


def normalizada_a_pixeles(x_norm: float, y_norm: float) -> tuple[int, int]:
    """Convierte coordenadas normalizadas 0..1000 a píxeles reales del monitor principal."""
    w, h = resolucion_pantalla()
    x = int(round(max(0.0, min(1000.0, float(x_norm))) / 1000.0 * max(1, w - 1)))
    y = int(round(max(0.0, min(1000.0, float(y_norm))) / 1000.0 * max(1, h - 1)))
    return x, y


def _enviar_inputs(eventos: list[_INPUT]) -> None:
    if sys.platform != "win32" or not eventos:
        return
    arr = (_INPUT * len(eventos))(*eventos)
    ctypes.windll.user32.SendInput(len(eventos), ctypes.byref(arr), ctypes.sizeof(_INPUT))


def mover_y_clic(x_norm: float, y_norm: float, boton: str = "izquierdo", doble: bool = False) -> str:
    if sys.platform != "win32":
        raise RuntimeError("El control de mouse nativo solo está disponible en Windows.")
    _asegurar_dpi_windows()
    px, py = normalizada_a_pixeles(x_norm, y_norm)
    ctypes.windll.user32.SetCursorPos(px, py)
    time.sleep(0.04)

    btn = boton.strip().lower()
    if btn in ("derecho", "right"):
        down, up = _MOUSEEVENTF_RIGHTDOWN, _MOUSEEVENTF_RIGHTUP
    elif btn in ("medio", "middle"):
        down, up = _MOUSEEVENTF_MIDDLEDOWN, _MOUSEEVENTF_MIDDLEUP
    else:
        down, up = _MOUSEEVENTF_LEFTDOWN, _MOUSEEVENTF_LEFTUP

    veces = 2 if doble else 1
    for i in range(veces):
        _enviar_inputs(
            [
                _INPUT(type=_INPUT_MOUSE, union=_INPUT_UNION(mi=_MOUSEINPUT(dwFlags=down))),
                _INPUT(type=_INPUT_MOUSE, union=_INPUT_UNION(mi=_MOUSEINPUT(dwFlags=up))),
            ]
        )
        if i < veces - 1:
            time.sleep(0.06)

    tipo = "Doble clic" if doble else "Clic"
    return f"{tipo} ({btn}) en ({round(x_norm)}, {round(y_norm)}) → píxel ({px}, {py})."


def arrastrar_mouse(
    x1_norm: float,
    y1_norm: float,
    x2_norm: float,
    y2_norm: float,
    pasos: int = 16,
) -> str:
    if sys.platform != "win32":
        raise RuntimeError("El arrastre de mouse solo está disponible en Windows.")
    _asegurar_dpi_windows()
    p1x, p1y = normalizada_a_pixeles(x1_norm, y1_norm)
    p2x, p2y = normalizada_a_pixeles(x2_norm, y2_norm)
    n = max(4, min(60, int(pasos)))

    ctypes.windll.user32.SetCursorPos(p1x, p1y)
    time.sleep(0.03)
    _enviar_inputs([_INPUT(type=_INPUT_MOUSE, union=_INPUT_UNION(mi=_MOUSEINPUT(dwFlags=_MOUSEEVENTF_LEFTDOWN)))])
    try:
        for i in range(1, n + 1):
            if tecla_escape_presionada():
                break
            t = i / n
            ix = round(p1x + (p2x - p1x) * t)
            iy = round(p1y + (p2y - p1y) * t)
            ctypes.windll.user32.SetCursorPos(ix, iy)
            time.sleep(0.008)
    finally:
        _enviar_inputs([_INPUT(type=_INPUT_MOUSE, union=_INPUT_UNION(mi=_MOUSEINPUT(dwFlags=_MOUSEEVENTF_LEFTUP)))])

    return f"Arrastre de ({round(x1_norm)}, {round(y1_norm)}) a ({round(x2_norm)}, {round(y2_norm)})."


def dibujar_trazos(trazos: list[list[list[float]]]) -> str:
    """Dibuja múltiples trazos continuos con el lápiz/pincel activo en una sola operación (coordenadas 0..1000)."""
    if sys.platform != "win32":
        raise RuntimeError("El dibujo nativo solo está disponible en Windows.")
    if not trazos:
        raise ValueError("Debes indicar al menos un trazo con puntos [[x, y], ...].")
    _asegurar_dpi_windows()

    completados = 0
    for trazo in trazos[:24]:
        if tecla_escape_presionada():
            break
        puntos_validos: list[tuple[int, int]] = []
        for pt in trazo[:120]:
            if isinstance(pt, (list, tuple)) and len(pt) >= 2:
                puntos_validos.append(normalizada_a_pixeles(float(pt[0]), float(pt[1])))
        if not puntos_validos:
            continue

        x0, y0 = puntos_validos[0]
        ctypes.windll.user32.SetCursorPos(x0, y0)
        time.sleep(0.025)
        _enviar_inputs([_INPUT(type=_INPUT_MOUSE, union=_INPUT_UNION(mi=_MOUSEINPUT(dwFlags=_MOUSEEVENTF_LEFTDOWN)))])
        try:
            if len(puntos_validos) == 1:
                time.sleep(0.03)
            else:
                for (ax, ay), (bx, by) in zip(puntos_validos, puntos_validos[1:]):
                    if tecla_escape_presionada():
                        break
                    dist = max(abs(bx - ax), abs(by - ay))
                    sub = max(2, min(18, dist // 12))
                    for k in range(1, sub + 1):
                        t = k / sub
                        ctypes.windll.user32.SetCursorPos(round(ax + (bx - ax) * t), round(ay + (by - ay) * t))
                        time.sleep(0.005)
        finally:
            _enviar_inputs([_INPUT(type=_INPUT_MOUSE, union=_INPUT_UNION(mi=_MOUSEINPUT(dwFlags=_MOUSEEVENTF_LEFTUP)))])
        time.sleep(0.025)
        completados += 1

    return f"Se dibujaron {completados} trazo(s) continuos en el lienzo."


def desplazar_rueda(direccion: str = "abajo", pasos: int = 4) -> str:
    if sys.platform != "win32":
        raise RuntimeError("El desplazamiento nativo solo está disponible en Windows.")
    cantidad = max(1, min(20, int(pasos)))
    dir_baja = direccion.strip().lower()
    delta = 120 * cantidad if dir_baja in ("arriba", "up") else -120 * cantidad
    # mouseData es unsigned long en ctypes; convertimos el delta con signo en complemento a 2 de 32 bits.
    mouse_data = delta & 0xFFFFFFFF
    _enviar_inputs(
        [_INPUT(type=_INPUT_MOUSE, union=_INPUT_UNION(mi=_MOUSEINPUT(mouseData=mouse_data, dwFlags=_MOUSEEVENTF_WHEEL)))]
    )
    return f"Desplazamiento hacia {'arriba' if delta > 0 else 'abajo'} ({cantidad} pasos)."


def escribir_unicode(texto: str, presionar_enter: bool = False) -> str:
    if sys.platform != "win32":
        raise RuntimeError("La escritura nativa solo está disponible en Windows.")
    eventos: list[_INPUT] = []
    raw_u16 = texto.encode("utf-16-le")
    for i in range(0, len(raw_u16), 2):
        code = int.from_bytes(raw_u16[i : i + 2], "little")
        eventos.append(
            _INPUT(type=_INPUT_KEYBOARD, union=_INPUT_UNION(ki=_KEYBDINPUT(wVk=0, wScan=code, dwFlags=_KEYEVENTF_UNICODE)))
        )
        eventos.append(
            _INPUT(
                type=_INPUT_KEYBOARD,
                union=_INPUT_UNION(ki=_KEYBDINPUT(wVk=0, wScan=code, dwFlags=_KEYEVENTF_UNICODE | _KEYEVENTF_KEYUP)),
            )
        )
    if presionar_enter:
        eventos.append(_INPUT(type=_INPUT_KEYBOARD, union=_INPUT_UNION(ki=_KEYBDINPUT(wVk=0x0D))))
        eventos.append(_INPUT(type=_INPUT_KEYBOARD, union=_INPUT_UNION(ki=_KEYBDINPUT(wVk=0x0D, dwFlags=_KEYEVENTF_KEYUP))))
    _enviar_inputs(eventos)
    return f"Texto escrito: «{texto[:80]}»" + (" + Enter." if presionar_enter else ".")


def _vk_de_tecla(tecla: str) -> int | None:
    t = tecla.strip().lower()
    if t in _VK_MAP:
        return _VK_MAP[t]
    if len(t) == 1:
        ch = t.upper()
        if "A" <= ch <= "Z" or "0" <= ch <= "9":
            return ord(ch)
    return None


def enviar_combinacion(combinacion: str) -> str:
    if sys.platform != "win32":
        raise RuntimeError("Los atajos de teclado nativos solo están disponibles en Windows.")
    partes = [p.strip() for p in combinacion.replace("-", "+").split("+") if p.strip()]
    vks = [_vk_de_tecla(p) for p in partes]
    if not vks or any(v is None for v in vks):
        raise ValueError(f"Combinación de teclas no reconocida: «{combinacion}»")
    codigos = [int(v) for v in vks if v is not None]
    downs = [_INPUT(type=_INPUT_KEYBOARD, union=_INPUT_UNION(ki=_KEYBDINPUT(wVk=vk))) for vk in codigos]
    ups = [
        _INPUT(type=_INPUT_KEYBOARD, union=_INPUT_UNION(ki=_KEYBDINPUT(wVk=vk, dwFlags=_KEYEVENTF_KEYUP)))
        for vk in reversed(codigos)
    ]
    _enviar_inputs(downs + ups)
    return f"Atajo enviado: {combinacion}."


def abrir_url_sistema(url: str) -> str:
    limpia = url.strip()
    if not (limpia.startswith("http://") or limpia.startswith("https://")):
        limpia = f"https://{limpia}"
    webbrowser.open(limpia)
    return f"URL abierta en el navegador: {limpia}"


def abrir_aplicacion_sistema(nombre_o_ruta: str, argumentos: str = "") -> str:
    objetivo = nombre_o_ruta.strip()
    if not objetivo:
        raise ValueError("Indica el nombre o ruta de la aplicación.")
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    if sys.platform == "win32":
        ps = f"Start-Process -FilePath $env:SV_APP" + (" -ArgumentList $env:SV_ARGS" if argumentos.strip() else "")
        env = subprocess.os.environ.copy()
        env["SV_APP"] = objetivo
        env["SV_ARGS"] = argumentos.strip()
        res = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
            env=env,
            capture_output=True,
            timeout=10,
            creationflags=creationflags,
            check=False,
        )
        if res.returncode != 0:
            err = res.stderr.decode("utf-8", errors="ignore").strip()
            raise RuntimeError(err or f"No se pudo abrir «{objetivo}».")
        return f"Aplicación lanzada: {objetivo}"
    raise RuntimeError("Abrir aplicaciones solo está implementado en Windows.")


def ejecutar_comando_powershell(comando: str) -> str:
    from backend.agente import seguridad_agente

    limpio = comando.strip()
    if not limpio:
        raise ValueError("El comando está vacío.")
    seguridad_agente.exigir_comando_no_bloqueado(limpio)
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.Popen(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", limpio],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        creationflags=creationflags,
    )
    try:
        out_b, err_b = proc.communicate(timeout=18)
    except subprocess.TimeoutExpired:
        if sys.platform == "win32":
            try:
                subprocess.run(
                    ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=5,
                    creationflags=creationflags,
                    check=False,
                )
            except Exception:  # noqa: BLE001
                pass
        try:
            proc.kill()
        except OSError:
            pass
        return (
            "El comando superó 18 s y fue detenido (puede estar esperando entrada por teclado o una ventana abierta). "
            "Para mostrarlo en una terminal interactiva usa `abrir_terminal_con_comando`."
        )
    salida = out_b.decode("utf-8", errors="ignore").strip()
    err = err_b.decode("utf-8", errors="ignore").strip()
    if proc.returncode != 0:
        return f"Código {proc.returncode}: {(err or salida)[:1500]}"
    return (salida or "Comando ejecutado correctamente.")[:1500]
