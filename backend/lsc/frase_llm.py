# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 7. Glosas → frase en español con Bedrock (Converse), caché y respaldo si tarda más de 3 s o falla.
from __future__ import annotations

import logging
import threading
from collections import OrderedDict
from functools import lru_cache
from pathlib import Path
from typing import Any

import boto3
from botocore.config import Config

from backend.core.config import obtener_config
from backend.core.schemas import Frase

log = logging.getLogger(__name__)

TAMANO_CACHE = 512
MAX_CARACTERES = 200
_RUTA_PROMPT = Path(__file__).parent / "prompts" / "glosas_a_frase.md"

_cache: OrderedDict[tuple[str, ...], str] = OrderedDict()
_candado = threading.Lock()


@lru_cache(maxsize=1)
def _prompt() -> str:
    return _RUTA_PROMPT.read_text(encoding="utf-8")


@lru_cache(maxsize=1)
def obtener_cliente() -> Any:
    config = obtener_config()
    return boto3.client(
        "bedrock-runtime",
        region_name=config.aws_region,
        config=Config(
            connect_timeout=1,
            read_timeout=config.bedrock_timeout_s,
            retries={"max_attempts": 1, "mode": "standard"},
        ),
    )


def limpiar_cache() -> None:
    with _candado:
        _cache.clear()


def _de_cache(clave: tuple[str, ...]) -> str | None:
    with _candado:
        if clave in _cache:
            _cache.move_to_end(clave)
            return _cache[clave]
    return None


def _a_cache(clave: tuple[str, ...], frase: str) -> None:
    with _candado:
        _cache[clave] = frase
        _cache.move_to_end(clave)
        while len(_cache) > TAMANO_CACHE:
            _cache.popitem(last=False)


def _salida_valida(texto: str) -> str | None:
    frase = texto.strip().strip('"“”«»').strip()
    if not frase or "\n" in frase or len(frase) > MAX_CARACTERES:
        return None
    return frase


def _llamar_bedrock(glosas: tuple[str, ...]) -> str | None:
    respuesta = obtener_cliente().converse(
        modelId=obtener_config().bedrock_model_id,
        system=[{"text": _prompt()}],
        messages=[{"role": "user", "content": [{"text": " ".join(glosas)}]}],
        inferenceConfig={"temperature": 0, "maxTokens": 80},
    )
    bloques = respuesta["output"]["message"]["content"]
    return _salida_valida("".join(b.get("text", "") for b in bloques))


def respaldo(glosas: tuple[str, ...]) -> str:
    return " ".join(glosas).lower()


def formar_frase(glosas: list[str]) -> Frase:
    clave = tuple(glosas)
    guardada = _de_cache(clave)
    if guardada is not None:
        return Frase(frase=guardada, origen="cache")
    try:
        frase = _llamar_bedrock(clave)
    except Exception as exc:  # noqa: BLE001 - tiempo agotado, credenciales, cuota: siempre respaldo
        log.warning("Bedrock no respondió (%s); se usa el respaldo", type(exc).__name__)
        frase = None
    if frase is None:
        return Frase(frase=respaldo(clave), origen="respaldo")
    _a_cache(clave, frase)
    return Frase(frase=frase, origen="bedrock")
