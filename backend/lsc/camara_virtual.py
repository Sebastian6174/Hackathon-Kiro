"""Cámara virtual de baja latencia con subtítulos en vivo (pyvirtualcam → OBS Virtual Camera / Unity Video Capture)."""
from __future__ import annotations

import io
import logging
import sys
import threading
from typing import Any

import numpy as np
from pydantic import BaseModel

log = logging.getLogger(__name__)

ANCHO_DEFECTO = 960
ALTO_DEFECTO = 540
FPS_DEFECTO = 30

_candado_estado = threading.Lock()
_sesion_activa: SesionCamaraVirtual | None = None


class EstadoCamaraVirtual(BaseModel):
    disponible: bool
    pyvirtualcam_instalado: bool
    driver_detectado: str | None = None
    activa: bool = False
    dispositivo: str = ""
    ancho: int = ANCHO_DEFECTO
    alto: int = ALTO_DEFECTO
    fps: int = FPS_DEFECTO
    cuadros_enviados: int = 0
    mensaje: str = ""


def _pyvirtualcam_disponible() -> bool:
    try:
        import pyvirtualcam  # noqa: F401
        return True
    except ImportError:
        return False


def _cv2_disponible() -> bool:
    try:
        import cv2  # noqa: F401
        return True
    except ImportError:
        return False


def detectar_driver_windows() -> str | None:
    """Detecta en el registro de DirectShow si OBS Virtual Camera o Unity Video Capture están instalados."""
    if sys.platform != "win32":
        return None
    try:
        import winreg
    except ImportError:
        return None

    claves_base = (
        r"SOFTWARE\Classes\CLSID\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\Instance",
        r"SOFTWARE\Classes\WOW6432Node\CLSID\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\Instance",
    )
    detectados: list[str] = []
    for ruta in claves_base:
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, ruta) as clave:
                i = 0
                while True:
                    try:
                        sub = winreg.EnumKey(clave, i)
                        i += 1
                    except OSError:
                        break
                    try:
                        with winreg.OpenKey(clave, sub) as subclave:
                            nombre, _ = winreg.QueryValueEx(subclave, "FriendlyName")
                            texto = str(nombre).strip()
                            bajo = texto.lower()
                            if "obs virtual camera" in bajo or "unity video capture" in bajo:
                                detectados.append(texto)
                    except OSError:
                        continue
        except OSError:
            continue

    for nombre in detectados:
        if "obs" in nombre.lower():
            return nombre
    return detectados[0] if detectados else None


def obtener_estado() -> EstadoCamaraVirtual:
    instalado = _pyvirtualcam_disponible()
    driver = detectar_driver_windows() if sys.platform == "win32" else ("v4l2loopback" if instalado else None)

    with _candado_estado:
        sesion = _sesion_activa
        if sesion is not None and sesion.abierta:
            return EstadoCamaraVirtual(
                disponible=True,
                pyvirtualcam_instalado=instalado,
                driver_detectado=driver or sesion.dispositivo,
                activa=True,
                dispositivo=sesion.dispositivo,
                ancho=sesion.ancho,
                alto=sesion.alto,
                fps=sesion.fps,
                cuadros_enviados=sesion.cuadros_enviados,
                mensaje=f"Transmitiendo en vivo hacia «{sesion.dispositivo}» ({sesion.ancho}×{sesion.alto}).",
            )

    if not instalado:
        return EstadoCamaraVirtual(
            disponible=False,
            pyvirtualcam_instalado=False,
            driver_detectado=driver,
            mensaje="Falta instalar el paquete pyvirtualcam en Python.",
        )

    if sys.platform == "win32" and not driver:
        return EstadoCamaraVirtual(
            disponible=False,
            pyvirtualcam_instalado=True,
            driver_detectado=None,
            mensaje="Instala OBS Studio (solo necesitas su driver de Cámara Virtual) o Unity Video Capture y pulsa Recargar.",
        )

    return EstadoCamaraVirtual(
        disponible=True,
        pyvirtualcam_instalado=True,
        driver_detectado=driver,
        dispositivo=driver or "",
        mensaje=f"Lista para transmitir hacia «{driver or 'Cámara virtual'}».",
    )


def decodificar_cuadro_bgr(datos: bytes, ancho: int, alto: int) -> np.ndarray:
    """Decodifica un cuadro JPEG directamente a BGR uint8 (sin conversión extra de color) usando OpenCV."""
    import cv2  # type: ignore[import-untyped]

    buf = np.frombuffer(datos, dtype=np.uint8)
    bgr = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError("Cuadro de imagen inválido")
    if bgr.shape[1] != ancho or bgr.shape[0] != alto:
        bgr = cv2.resize(bgr, (ancho, alto), interpolation=cv2.INTER_LINEAR)
    return bgr


def decodificar_cuadro_rgb(datos: bytes, ancho: int, alto: int) -> np.ndarray:
    """Decodifica un cuadro JPEG/PNG a un arreglo numpy RGB (alto, ancho, 3) uint8."""
    try:
        import cv2  # type: ignore[import-untyped]

        bgr = decodificar_cuadro_bgr(datos, ancho, alto)
        return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    except ImportError:
        from PIL import Image

        img = Image.open(io.BytesIO(datos)).convert("RGB")
        if img.size != (ancho, alto):
            img = img.resize((ancho, alto), Image.Resampling.BILINEAR)
        return np.asarray(img, dtype=np.uint8)


class SesionCamaraVirtual:
    """
    Sesión de cámara virtual de baja latencia:
    - El WebSocket solo actualiza `ultimo_jpeg` sin bloquearse (descarta automáticamente cuadros viejos).
    - Un hilo dedicado decodifica solo el cuadro más reciente y lo envía a pyvirtualcam en BGR/RGB directo.
    """

    def __init__(self, ancho: int = ANCHO_DEFECTO, alto: int = ALTO_DEFECTO, fps: int = FPS_DEFECTO) -> None:
        # Dimensiones pares para compatibilidad óptima con NV12/I420 en OBS Virtual Camera.
        self.ancho = max(320, min(1920, int(ancho))) & ~1
        self.alto = max(240, min(1080, int(alto))) & ~1
        self.fps = max(15, min(60, int(fps)))
        self.cuadros_enviados = 0
        self.abierta = False
        self.dispositivo = ""
        self._usar_bgr = _cv2_disponible()
        self._cam: Any = None
        self._candado = threading.Lock()
        self._candado_cola = threading.Lock()
        self._evento = threading.Event()
        self._ultimo_jpeg: bytes | None = None
        self._hilo: threading.Thread | None = None

    def abrir(self) -> str:
        global _sesion_activa
        try:
            import pyvirtualcam  # type: ignore[import-untyped]
        except ImportError as exc:
            raise RuntimeError("Falta instalar pyvirtualcam en el entorno de Python.") from exc

        with _candado_estado:
            previa = _sesion_activa
        if previa is not None and previa is not self:
            previa.cerrar()

        formato = pyvirtualcam.PixelFormat.BGR if self._usar_bgr else pyvirtualcam.PixelFormat.RGB
        try:
            cam = pyvirtualcam.Camera(
                width=self.ancho,
                height=self.alto,
                fps=self.fps,
                fmt=formato,
            )
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError(
                "No se encontró un driver de cámara virtual en Windows. "
                "Instala OBS Studio (incluye OBS Virtual Camera) o Unity Video Capture e inténtalo de nuevo."
            ) from exc

        self._cam = cam
        self.dispositivo = str(getattr(cam, "device", "OBS Virtual Camera"))
        self.abierta = True
        self._hilo = threading.Thread(target=self._bucle_envio, name="senas-vivas-vcam", daemon=True)
        self._hilo.start()
        with _candado_estado:
            _sesion_activa = self
        log.info(
            "Cámara virtual iniciada: %s (%dx%d @ %dfps, fmt=%s)",
            self.dispositivo,
            self.ancho,
            self.alto,
            self.fps,
            "BGR" if self._usar_bgr else "RGB",
        )
        return self.dispositivo

    def encolar_jpeg(self, datos: bytes) -> None:
        """Guarda únicamente el cuadro más reciente (descarta cualquier cuadro atrasado para latencia mínima)."""
        if not self.abierta or not datos:
            return
        with self._candado_cola:
            self._ultimo_jpeg = datos
        self._evento.set()

    def _bucle_envio(self) -> None:
        while self.abierta:
            if not self._evento.wait(timeout=0.15):
                continue
            self._evento.clear()
            with self._candado_cola:
                datos = self._ultimo_jpeg
                self._ultimo_jpeg = None
            if not datos or not self.abierta:
                continue
            try:
                cuadro = (
                    decodificar_cuadro_bgr(datos, self.ancho, self.alto)
                    if self._usar_bgr
                    else decodificar_cuadro_rgb(datos, self.ancho, self.alto)
                )
            except Exception:  # noqa: BLE001
                continue
            with self._candado:
                if not self.abierta or self._cam is None:
                    break
                try:
                    self._cam.send(cuadro)
                    self.cuadros_enviados += 1
                except Exception:  # noqa: BLE001
                    break

    def enviar_jpeg(self, datos: bytes) -> None:
        """Compatibilidad síncrona (encola en el hilo de envío)."""
        self.encolar_jpeg(datos)

    def cerrar(self) -> None:
        global _sesion_activa
        self.abierta = False
        self._evento.set()
        hilo = self._hilo
        self._hilo = None
        if hilo is not None and hilo.is_alive() and hilo is not threading.current_thread():
            hilo.join(timeout=1.0)
        with self._candado:
            cam = self._cam
            self._cam = None
        if cam is not None:
            try:
                cam.close()
            except Exception:  # noqa: BLE001
                pass
        with _candado_estado:
            if _sesion_activa is self:
                _sesion_activa = None
