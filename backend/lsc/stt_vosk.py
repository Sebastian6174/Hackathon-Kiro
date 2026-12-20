"""Reconocimiento de voz 100 % offline en español usando Vosk (vosk-model-small-es-0.42).

No depende de paquetes de idioma de Windows ni de conexión a internet.
"""
from __future__ import annotations

import json
import logging
import threading
from typing import Any

from backend.core.config import obtener_config

log = logging.getLogger(__name__)

_modelo: Any | None = None
_candado = threading.Lock()


def obtener_modelo() -> Any:
    """Carga el modelo Vosk una sola vez en memoria. Lanza RuntimeError si falta vosk o el modelo."""
    global _modelo
    with _candado:
        if _modelo is not None:
            return _modelo
        ruta = obtener_config().vosk_model_path
        if not ruta.is_dir():
            raise RuntimeError(
                f"No se encontró el modelo de voz offline en {ruta}. Descarga vosk-model-small-es-0.42."
            )
        try:
            import vosk  # type: ignore[import-untyped]
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError("La librería vosk no está instalada en el backend.") from exc

        vosk.SetLogLevel(-1)
        _modelo = vosk.Model(str(ruta))
        log.info("Modelo Vosk offline cargado desde %s", ruta)
        return _modelo


def crear_reconocedor(frecuencia: int = 16000) -> Any:
    """Crea un KaldiRecognizer listo para recibir PCM Int16 mono a `frecuencia` Hz."""
    import vosk  # type: ignore[import-untyped]

    modelo = obtener_modelo()
    rec = vosk.KaldiRecognizer(modelo, float(frecuencia))
    rec.SetWords(False)
    return rec


def extraer_texto(json_crudo: str, clave: str) -> str:
    try:
        datos = json.loads(json_crudo)
        valor = datos.get(clave, "")
        return str(valor).strip() if isinstance(valor, str) else ""
    except Exception:  # noqa: BLE001
        return ""
