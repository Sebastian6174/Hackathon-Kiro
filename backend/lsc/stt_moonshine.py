"""Reconocimiento de voz 100 % local en streaming para español usando Moonshine Voice (ONNX CPU).

Proporciona transcripción neuronal en tiempo real palabra por palabra (<250 ms) con precisión
muy superior a Vosk small, sin API keys, sin créditos y con descarga automática a caché local
si el modelo no viene preempaquetado en `ml/modelos/moonshine-small-streaming-es`.
"""
from __future__ import annotations

import logging
import os
import threading
from pathlib import Path
from typing import Any

import numpy as np

from backend.core import memoria
from backend.lsc.stt_vosk import (
    construir_terminos_clave_bilingues,
    normalizar_terminos_ingles,
)

log = logging.getLogger(__name__)

_MODELO_LOCAL_DIR = Path("ml/modelos/moonshine-small-streaming-es")
TIEMPO_INACTIVIDAD_DESCARGA_S = 180.0
_transcriptor: Any | None = None
_nombre_motor: str = "moonshine-small-es"
_candado_carga = threading.Lock()
_sesiones_activas: int = 0
_temporizador_descarga: threading.Timer | None = None


def _cancelar_temporizador_descarga() -> None:
    global _temporizador_descarga
    if _temporizador_descarga is not None:
        _temporizador_descarga.cancel()
        _temporizador_descarga = None


def descargar_modelo() -> bool:
    """Libera de RAM el transcriptor ONNX de Moonshine si no hay sesiones activas (~175 MB)."""
    global _transcriptor
    with _candado_carga:
        _cancelar_temporizador_descarga()
        if _sesiones_activas > 0 or _transcriptor is None:
            return False
        viejo = _transcriptor
        _transcriptor = None
    try:
        cerrar = getattr(viejo, "close", None)
        if callable(cerrar):
            cerrar()
    except Exception:  # noqa: BLE001
        pass
    del viejo
    memoria.recortar_memoria_proceso()
    log.info("Modelo Moonshine descargado por inactividad para liberar RAM")
    return True


def _programar_descarga_si_inactivo() -> None:
    global _temporizador_descarga
    _cancelar_temporizador_descarga()
    if _sesiones_activas == 0 and _transcriptor is not None and TIEMPO_INACTIVIDAD_DESCARGA_S > 0:
        timer = threading.Timer(TIEMPO_INACTIVIDAD_DESCARGA_S, descargar_modelo)
        timer.daemon = True
        timer.start()
        _temporizador_descarga = timer


def _registrar_sesion_activa() -> None:
    global _sesiones_activas
    with _candado_carga:
        _sesiones_activas += 1
        _cancelar_temporizador_descarga()


def _liberar_sesion_activa() -> None:
    global _sesiones_activas
    with _candado_carga:
        _sesiones_activas = max(0, _sesiones_activas - 1)
        _programar_descarga_si_inactivo()


def _resolver_modelo_es() -> tuple[str, Any, str]:
    """Devuelve `(ruta_modelo, model_arch, etiqueta_motor)` usando carpeta empaquetada, caché local o descarga."""
    import moonshine_voice as mv  # type: ignore[import-untyped]

    candidatas: list[Path] = []
    env_ruta = os.environ.get("MOONSHINE_MODEL_PATH", "").strip()
    if env_ruta:
        candidatas.append(Path(env_ruta))
    candidatas.append(_MODELO_LOCAL_DIR)

    for carpeta in candidatas:
        if carpeta.is_dir() and (carpeta / "tokenizer.bin").is_file():
            return str(carpeta), mv.ModelArch.SMALL_STREAMING, "moonshine-small-streaming-es"

    ruta, arch = mv.get_model_for_language("es")
    arch_nombre = mv.model_arch_to_string(arch) if hasattr(mv, "model_arch_to_string") else str(arch)
    return str(ruta), arch, f"moonshine-{arch_nombre}-es"


def obtener_transcriptor() -> tuple[Any, str]:
    """Carga el transcriptor Moonshine una sola vez en memoria (thread-safe)."""
    global _transcriptor, _nombre_motor
    with _candado_carga:
        if _transcriptor is not None:
            return _transcriptor, _nombre_motor
        try:
            import moonshine_voice as mv  # type: ignore[import-untyped]
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError("La librería moonshine-voice no está instalada en el backend.") from exc

        ruta, arch, etiqueta = _resolver_modelo_es()
        transcriptor = mv.Transcriber(
            model_path=ruta,
            model_arch=arch,
            update_interval=0.22,
            options={"identify_speakers": "false"},
        )
        # Sesga el decodificador neuronal hacia nombres reales de apps en inglés/español e instaladas en el PC.
        try:
            terminos = construir_terminos_clave_bilingues(maximo=85)
            if terminos and hasattr(transcriptor, "set_keyterms"):
                transcriptor.set_keyterms(terminos)
        except Exception as exc_kt:  # noqa: BLE001
            log.debug("No se pudieron aplicar keyterms bilingües en Moonshine: %s", exc_kt)
        _transcriptor = transcriptor
        _nombre_motor = etiqueta
        log.info("Modelo Moonshine streaming (%s) cargado desde %s", etiqueta, ruta)
        return _transcriptor, _nombre_motor


class SesionMoonshine:
    """Sesión de streaming PCM 16 kHz Int16 mono para una conexión WebSocket de voz."""

    def __init__(self, transcriptor: Any, motor: str, frecuencia: int = 16000) -> None:
        self._transcriptor = transcriptor
        self.motor = motor
        self._frecuencia = frecuencia
        self._lock = threading.Lock()
        self._pendientes: list[tuple[str, str]] = []
        self._ultimo_parcial = ""
        self._silenciar_eventos = False
        self._cerrada = False
        self._stream: Any | None = None
        _registrar_sesion_activa()
        try:
            self._crear_y_arrancar_stream()
        except Exception:
            self._cerrada = True
            _liberar_sesion_activa()
            raise

    def _crear_listener(self) -> Any:
        import moonshine_voice as mv  # type: ignore[import-untyped]

        sesion = self

        class _Listener(mv.TranscriptEventListener):
            def on_line_text_changed(self, event: Any) -> None:
                if sesion._silenciar_eventos:
                    return
                crudo = getattr(getattr(event, "line", None), "text", "") or ""
                texto = normalizar_terminos_ingles(str(crudo).strip())
                if texto and texto != sesion._ultimo_parcial:
                    sesion._ultimo_parcial = texto
                    sesion._pendientes.append(("parcial", texto))

            def on_line_completed(self, event: Any) -> None:
                if sesion._silenciar_eventos:
                    return
                crudo = getattr(getattr(event, "line", None), "text", "") or ""
                texto = normalizar_terminos_ingles(str(crudo).strip())
                sesion._ultimo_parcial = ""
                if texto:
                    sesion._pendientes.append(("final", texto))

            def on_error(self, event: Any) -> None:
                err = getattr(event, "error", None)
                log.warning("Error interno en stream Moonshine: %s", err)

        return _Listener()

    def _crear_y_arrancar_stream(self) -> None:
        stream = self._transcriptor.create_stream(update_interval=0.22)
        stream.add_listener(self._crear_listener())
        stream.start()
        self._stream = stream

    def procesar_pcm(self, datos: bytes) -> list[tuple[str, str]]:
        """Alimenta un bloque PCM Int16 mono y devuelve los eventos `('parcial'|'final', texto)` emitidos."""
        if not datos or len(datos) < 2:
            return []
        with self._lock:
            if self._cerrada or self._stream is None:
                return []
            self._pendientes.clear()
            # Recorta byte sobrante si el paquete no es múltiplo de 2 bytes.
            usable = datos[: len(datos) - (len(datos) % 2)]
            muestras = (np.frombuffer(usable, dtype=np.int16).astype(np.float32) * (1.0 / 32768.0)).tolist()
            self._stream.add_audio(muestras, self._frecuencia)
            eventos = list(self._pendientes)
            self._pendientes.clear()
            return eventos

    def reiniciar(self) -> None:
        """Descarta audio acumulado (ej. durante pausa anti-eco) sin emitir finales fantasmas."""
        with self._lock:
            if self._cerrada:
                return
            self._silenciar_eventos = True
            self._pendientes.clear()
            self._ultimo_parcial = ""
            viejo = self._stream
            self._stream = None
            if viejo is not None:
                try:
                    viejo.close()
                except Exception:  # noqa: BLE001
                    pass
            self._crear_y_arrancar_stream()
            self._silenciar_eventos = False

    def cerrar(self) -> None:
        """Libera el stream nativo ONNX de esta sesión y programa descarga automática si no quedan sesiones."""
        with self._lock:
            if self._cerrada:
                return
            self._cerrada = True
            self._silenciar_eventos = True
            self._pendientes.clear()
            viejo = self._stream
            self._stream = None
            if viejo is not None:
                try:
                    viejo.close()
                except Exception:  # noqa: BLE001
                    pass
        _liberar_sesion_activa()


def crear_sesion(frecuencia: int = 16000) -> SesionMoonshine:
    """Crea una sesión de streaming Moonshine lista para recibir audio PCM a `frecuencia` Hz."""
    transcriptor, motor = obtener_transcriptor()
    return SesionMoonshine(transcriptor, motor=motor, frecuencia=frecuencia)
