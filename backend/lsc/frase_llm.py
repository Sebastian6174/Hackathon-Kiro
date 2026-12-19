# Persona 2 · Backend Traductor · spec lsc-core
# Tareas 7 y 13.2. Glosas → frase en español con OpenRouter, caché y respaldo si tarda más de 3 s o falla.
from __future__ import annotations

import logging
import threading
from collections import OrderedDict
from functools import lru_cache
from pathlib import Path

import httpx

from backend.core.config import obtener_config
from backend.core.schemas import Frase

log = logging.getLogger(__name__)

URL_OPENROUTER = "https://openrouter.ai/api/v1/chat/completions"
TAMANO_CACHE = 512
MAX_CARACTERES = 200
MAX_TOKENS = 80
_RUTA_PROMPT = Path(__file__).parent / "prompts" / "glosas_a_frase.md"

# Las pruebas inyectan un httpx.MockTransport aquí; en producción es None (red real).
_transporte: httpx.BaseTransport | None = None

_cache: OrderedDict[tuple[str, ...], str] = OrderedDict()
_candado = threading.Lock()


@lru_cache(maxsize=1)
def _prompt() -> str:
    return _RUTA_PROMPT.read_text(encoding="utf-8")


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


def _llamar_openrouter(glosas: tuple[str, ...]) -> str | None:
    """Devuelve la frase validada, o None si no hay clave o la salida no es válida."""
    config = obtener_config()
    if not config.openrouter_api_key:
        return None
    cuerpo = {
        "model": config.openrouter_model,
        "temperature": 0,
        "max_tokens": MAX_TOKENS,
        "messages": [
            {"role": "system", "content": _prompt()},
            {"role": "user", "content": " ".join(glosas)},
        ],
    }
    cabeceras = {"Authorization": f"Bearer {config.openrouter_api_key}"}
    with httpx.Client(timeout=config.frase_timeout_s, transport=_transporte) as http:
        respuesta = http.post(URL_OPENROUTER, json=cuerpo, headers=cabeceras)
    respuesta.raise_for_status()
    contenido = respuesta.json()["choices"][0]["message"]["content"]
    return _salida_valida(contenido or "")


def respaldo(glosas: tuple[str, ...]) -> str:
    return " ".join(glosas).lower()


def formar_frase(glosas: list[str]) -> Frase:
    clave = tuple(glosas)
    guardada = _de_cache(clave)
    if guardada is not None:
        return Frase(frase=guardada, origen="cache")
    try:
        frase = _llamar_openrouter(clave)
    except Exception as exc:  # noqa: BLE001 - tiempo agotado, HTTP, JSON: siempre respaldo
        # Solo el tipo de excepción: el mensaje de httpx podría incluir datos de la petición.
        log.warning(
            "OpenRouter no respondió (%s); se usa el respaldo", type(exc).__name__
        )
        frase = None
    if frase is None:
        return Frase(frase=respaldo(clave), origen="respaldo")
    _a_cache(clave, frase)
    return Frase(frase=frase, origen="openrouter")
