# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 8. Texto → audio MP3 con Polly (voz neural). Si falla, 503 y el frontend usa speechSynthesis.
from __future__ import annotations

import logging
import threading
from collections import OrderedDict
from functools import lru_cache
from typing import Any

import boto3
from botocore.config import Config

from backend.core.config import obtener_config
from backend.core.errors import ErrorApi

log = logging.getLogger(__name__)

TAMANO_CACHE = 128
# Polly no tiene voz es-CO; Mia (es-MX, neural) es la variante latinoamericana más cercana.
IDIOMA = "es-MX"

_cache: OrderedDict[str, bytes] = OrderedDict()
_candado = threading.Lock()


@lru_cache(maxsize=1)
def obtener_cliente() -> Any:
    return boto3.client(
        "polly",
        region_name=obtener_config().aws_region,
        config=Config(connect_timeout=1, read_timeout=5, retries={"max_attempts": 1, "mode": "standard"}),
    )


def limpiar_cache() -> None:
    with _candado:
        _cache.clear()


def sintetizar(texto: str) -> bytes:
    with _candado:
        if texto in _cache:
            _cache.move_to_end(texto)
            return _cache[texto]
    try:
        respuesta = obtener_cliente().synthesize_speech(
            Text=texto,
            OutputFormat="mp3",
            VoiceId=obtener_config().polly_voice_id,
            Engine="neural",
            LanguageCode=IDIOMA,
        )
        audio: bytes = respuesta["AudioStream"].read()
    except Exception as exc:
        log.warning("Polly no respondió (%s)", type(exc).__name__)
        raise ErrorApi("voz_no_disponible", "La voz no está disponible; usa la del navegador", 503) from exc
    with _candado:
        _cache[texto] = audio
        while len(_cache) > TAMANO_CACHE:
            _cache.popitem(last=False)
    return audio
