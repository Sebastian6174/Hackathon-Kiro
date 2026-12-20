# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 8. Texto → audio MP3 con Polly (voz neural). Si falla, 503 y el frontend usa speechSynthesis.
from __future__ import annotations

import logging
import os
import threading
import time
from collections import OrderedDict
from functools import lru_cache
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import NoCredentialsError

from backend.core.config import obtener_config
from backend.core.errors import ErrorApi

log = logging.getLogger(__name__)

TAMANO_CACHE = 128
# Polly no tiene voz es-CO; Mia (es-MX, neural) es la variante latinoamericana más cercana.
IDIOMA = "es-MX"
# Si no hay credenciales AWS en este entorno, evitamos reintentar IMDS durante 60 s.
PAUSA_SIN_CREDENCIALES_S = 60.0

_cache: OrderedDict[str, bytes] = OrderedDict()
_candado = threading.Lock()
_sin_credenciales_hasta: float = 0.0


@lru_cache(maxsize=1)
def obtener_cliente() -> Any:
    # Evita el bloqueo de ~2,8 s esperando el servicio IMDS de EC2 cuando se corre en local sin credenciales.
    os.environ.setdefault("AWS_EC2_METADATA_DISABLED", "true")
    return boto3.client(
        "polly",
        region_name=obtener_config().aws_region,
        config=Config(connect_timeout=1, read_timeout=3, retries={"max_attempts": 1, "mode": "standard"}),
    )


def limpiar_cache() -> None:
    global _sin_credenciales_hasta
    with _candado:
        _cache.clear()
        _sin_credenciales_hasta = 0.0


def sintetizar(texto: str) -> bytes:
    global _sin_credenciales_hasta
    with _candado:
        if texto in _cache:
            _cache.move_to_end(texto)
            return _cache[texto]
        if _sin_credenciales_hasta > time.monotonic():
            raise ErrorApi("voz_no_disponible", "La voz no está disponible; usa la del navegador", 503)
    try:
        respuesta = obtener_cliente().synthesize_speech(
            Text=texto,
            OutputFormat="mp3",
            VoiceId=obtener_config().polly_voice_id,
            Engine="neural",
            LanguageCode=IDIOMA,
        )
        audio: bytes = respuesta["AudioStream"].read()
    except NoCredentialsError as exc:
        with _candado:
            _sin_credenciales_hasta = time.monotonic() + PAUSA_SIN_CREDENCIALES_S
        log.warning("Polly sin credenciales AWS; se usa la voz del navegador")
        raise ErrorApi("voz_no_disponible", "La voz no está disponible; usa la del navegador", 503) from exc
    except Exception as exc:
        log.warning("Polly no respondió (%s)", type(exc).__name__)
        raise ErrorApi("voz_no_disponible", "La voz no está disponible; usa la del navegador", 503) from exc
    with _candado:
        _cache[texto] = audio
        while len(_cache) > TAMANO_CACHE:
            _cache.popitem(last=False)
    return audio
