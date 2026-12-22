"""Reconocimiento de voz 100 % offline en español usando Vosk (vosk-model-small-es-0.42).

No depende de paquetes de idioma de Windows ni de conexión a internet.
"""
from __future__ import annotations

import json
import logging
import re
import threading
from typing import Any

from backend.core.config import obtener_config

log = logging.getLogger(__name__)

# Normalización fonética ES → EN para apps y términos en inglés dictados al modelo Vosk en español.
_REEMPLAZOS_BILINGUES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(?:maicrosoft|microsof|microsoft)\s+(?:ech|etch|eds|es|ex|edge)\b", re.I), "Microsoft Edge"),
    (re.compile(r"\b(?:gugol|gugel|gugul|google)\s+(?:mit|mid|met|meet)\b", re.I), "Google Meet"),
    (re.compile(r"\b(?:gugol|gugel|gugul|google)\s+(?:crom|cron|crome|chrome)\b", re.I), "Google Chrome"),
    (re.compile(r"\b(?:visual|bisual)\s+(?:estudio|studio)\s+(?:coud|cod|code)\b", re.I), "Visual Studio Code"),
    (re.compile(r"\b(?:pauer|power)\s*(?:poin|point)\b", re.I), "PowerPoint"),
    (re.compile(r"\b(?:chat)\s*(?:ge\s*pe\s*te|gepete|je\s*pe\s*te|gpt)\b", re.I), "ChatGPT"),
    (re.compile(r"\b(?:yutub|yutube|yu\s*tub|youtube)\b", re.I), "YouTube"),
    (re.compile(r"\b(?:guatsap|wasap|uatsap|whatsapp)\b", re.I), "WhatsApp"),
    (re.compile(r"\b(?:espotifai|espotifi|spotifai|spotify)\b", re.I), "Spotify"),
    (re.compile(r"\b(?:discor|discord)\b", re.I), "Discord"),
    (re.compile(r"\b(?:peint|pein|paint)\b", re.I), "Paint"),
    (re.compile(r"\b(?:guor|uord|word)\b", re.I), "Word"),
    (re.compile(r"\b(?:ecsel|excel)\b", re.I), "Excel"),
    (re.compile(r"\b(?:paiton|piton|python)\b", re.I), "Python"),
    (re.compile(r"\b(?:guit\s*jab|git\s*jab|guitjab|github)\b", re.I), "GitHub"),
    (re.compile(r"\b(?:tims|teams)\b", re.I), "Teams"),
    (re.compile(r"\b(?:crom|crome|chrome)\b", re.I), "Chrome"),
    (re.compile(r"\b(?:maincraf|maincraft|minecraft)\b", re.I), "Minecraft"),
    (re.compile(r"\b(?:o\s*be\s*ese|obs)\b", re.I), "OBS"),
    (re.compile(r"\b(?:ge\s*mail|yimail|gmail)\b", re.I), "Gmail"),
    (re.compile(r"\b(?:nouchon|noshon|notion)\b", re.I), "Notion"),
)


def normalizar_terminos_ingles(texto: str) -> str:
    """Corrige transcripciones fonéticas del modelo español hacia nombres reales de apps/herramientas en inglés."""
    salida = texto
    for patron, reemplazo in _REEMPLAZOS_BILINGUES:
        salida = patron.sub(reemplazo, salida)
    return salida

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
        return normalizar_terminos_ingles(str(valor).strip()) if isinstance(valor, str) else ""
    except Exception:  # noqa: BLE001
        return ""
