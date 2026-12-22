# Persona 2 · Backend Traductor · spec lsc-core
# Tareas 7 y 13.2. Glosas → frase natural en español con OpenRouter/Gemini, caché y motor offline LSC→Español.
from __future__ import annotations

import logging
import os
import re
import threading
from collections import OrderedDict
from functools import lru_cache
from pathlib import Path

import httpx

from backend.core.config import obtener_config
from backend.core.schemas import Frase

log = logging.getLogger(__name__)

URL_OPENROUTER = "https://openrouter.ai/api/v1/chat/completions"
URL_GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
TAMANO_CACHE = 512
MAX_CARACTERES = 200
MAX_TOKENS = 80
_RUTA_PROMPT = Path(__file__).parent / "prompts" / "glosas_a_frase.md"

# Las pruebas inyectan un httpx.MockTransport aquí; en producción es None (red real).
_transporte: httpx.BaseTransport | None = None

_cache: OrderedDict[tuple[str, ...], str] = OrderedDict()
_candado = threading.Lock()

# Diccionario de expresiones y tildes frecuentes en español de Colombia.
_EXPRESIONES_FIJAS: dict[str, str] = {
    "como estas": "¿cómo estás?",
    "como esta": "¿cómo está?",
    "como estan": "¿cómo están?",
    "como te llamas": "¿cómo te llamas?",
    "cual es tu nombre": "¿cuál es tu nombre?",
    "que hora es": "¿qué hora es?",
    "que paso": "¿qué pasó?",
    "que tal": "¿qué tal?",
    "buenos dias": "buenos días",
    "buenas tardes": "buenas tardes",
    "buenas noches": "buenas noches",
    "por favor": "por favor",
    "muchas gracias": "muchas gracias",
    "mucho gusto": "mucho gusto",
    "de nada": "de nada",
    "hasta luego": "hasta luego",
    "hasta manana": "hasta mañana",
    "nos vemos": "nos vemos",
    "lo siento": "lo siento",
    "necesito ayuda": "necesito ayuda",
    "no entiendo": "no entiendo",
    "no se": "no sé",
}

_TILDES: dict[str, str] = {
    "adios": "adiós",
    "aqui": "aquí",
    "alla": "allá",
    "bano": "baño",
    "codigo": "código",
    "dias": "días",
    "dificil": "difícil",
    "espanol": "español",
    "estomago": "estómago",
    "facil": "fácil",
    "ingles": "inglés",
    "manana": "mañana",
    "mas": "más",
    "medico": "médico",
    "musica": "música",
    "numero": "número",
    "pagina": "página",
    "perdon": "perdón",
    "rapido": "rápido",
    "senas": "señas",
    "si": "sí",
    "tambien": "también",
    "telefono": "teléfono",
    "todo": "todo",
}

_SALUDOS = {"hola", "buenos días", "buenas tardes", "buenas noches", "perdón", "disculpa"}
_CORTESIA_FINAL = {"gracias", "muchas gracias", "por favor"}
_INTERROGATIVAS: dict[str, str] = {
    "como": "cómo",
    "donde": "dónde",
    "cuando": "cuándo",
    "quien": "quién",
    "cual": "cuál",
    "cuanto": "cuánto",
    "que": "qué",
}
_ARTICULO_PARTE_CUERPO: dict[str, str] = {
    "cabeza": "la cabeza",
    "garganta": "la garganta",
    "espalda": "la espalda",
    "rodilla": "la rodilla",
    "mano": "la mano",
    "pierna": "la pierna",
    "barriga": "la barriga",
    "muela": "una muela",
    "estómago": "el estómago",
    "pecho": "el pecho",
    "brazo": "el brazo",
    "oído": "el oído",
    "oido": "el oído",
    "pie": "el pie",
    "cuello": "el cuello",
    "ojo": "el ojo",
}
_ESTAR_ADJETIVOS = {
    "bien",
    "mal",
    "cansado",
    "cansada",
    "enfermo",
    "enferma",
    "feliz",
    "triste",
    "listo",
    "lista",
    "ocupado",
    "ocupada",
    "preocupado",
    "preocupada",
}
_TENER_SUSTANTIVOS = {
    "fiebre",
    "hambre",
    "sed",
    "sueño",
    "sueno",
    "frío",
    "frio",
    "calor",
    "miedo",
    "tos",
    "gripe",
    "cita",
}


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
    # Nunca dejar guiones bajos de glosas sin limpiar en la salida hablada.
    frase = re.sub(r"_+", " ", frase)
    frase = re.sub(r"\s+", " ", frase).strip()
    return frase


def _llamar_openrouter(glosas: tuple[str, ...]) -> str | None:
    """Devuelve la frase validada, o None si no hay clave o la salida no es válida."""
    config = obtener_config()
    if not config.openrouter_api_key:
        return None
    glosas_limpias = " ".join(g.replace("_", " ") for g in glosas)
    cuerpo = {
        "model": config.openrouter_model,
        "temperature": 0,
        "max_tokens": MAX_TOKENS,
        "messages": [
            {"role": "system", "content": _prompt()},
            {"role": "user", "content": glosas_limpias},
        ],
    }
    cabeceras = {"Authorization": f"Bearer {config.openrouter_api_key}"}
    with httpx.Client(timeout=config.frase_timeout_s, transport=_transporte) as http:
        respuesta = http.post(URL_OPENROUTER, json=cuerpo, headers=cabeceras)
    respuesta.raise_for_status()
    contenido = respuesta.json()["choices"][0]["message"]["content"]
    return _salida_valida(contenido or "")


def _llamar_gemini(glosas: tuple[str, ...]) -> str | None:
    """Si el usuario configuró GEMINI_API_KEY en .env, forma la frase con Gemini Flash."""
    clave_gemini = os.environ.get("GEMINI_API_KEY", "").strip()
    if not clave_gemini or _transporte is not None:
        return None
    modelo = os.environ.get("GEMINI_MODEL", "gemini-2.0-flash").strip() or "gemini-2.0-flash"
    glosas_limpias = " ".join(g.replace("_", " ") for g in glosas)
    url = f"{URL_GEMINI_BASE}/{modelo}:generateContent?key={clave_gemini}"
    cuerpo = {
        "systemInstruction": {"parts": [{"text": _prompt()}]},
        "contents": [{"parts": [{"text": glosas_limpias}]}],
        "generationConfig": {"temperature": 0, "maxOutputTokens": MAX_TOKENS},
    }
    timeout = obtener_config().frase_timeout_s
    with httpx.Client(timeout=timeout) as http:
        respuesta = http.post(url, json=cuerpo)
    respuesta.raise_for_status()
    candidatos = respuesta.json().get("candidates") or []
    if not candidatos:
        return None
    partes = candidatos[0].get("content", {}).get("parts") or []
    texto = "".join(str(p.get("text", "")) for p in partes)
    return _salida_valida(texto)


def _limpiar_glosa(glosa: str) -> str:
    limpia = re.sub(r"[_-]+", " ", glosa.strip().lower())
    limpia = re.sub(r"\s+", " ", limpia).strip()
    if limpia in _EXPRESIONES_FIJAS:
        return _EXPRESIONES_FIJAS[limpia]
    palabras = [_TILDES.get(p, p) for p in limpia.split(" ") if p]
    return " ".join(palabras)


def _capitalizar_frase(texto: str) -> str:
    if not texto:
        return ""
    if texto.startswith(("¿", "¡")) and len(texto) > 1:
        return texto[0] + texto[1].upper() + texto[2:]
    return texto[0].upper() + texto[1:]


def _transformar_clausula(tokens: list[str]) -> str:
    """Convierte una secuencia de tokens LSC limpios en una cláusula natural en español."""
    if not tokens:
        return ""

    # Colapsa repeticiones consecutivas exactas (ej.: ["hola", "hola"] → ["hola"]).
    dedup: list[str] = []
    for t in tokens:
        if not dedup or dedup[-1] != t:
            dedup.append(t)
    tokens = dedup

    unido = " ".join(tokens)
    if unido in _EXPRESIONES_FIJAS:
        return _EXPRESIONES_FIJAS[unido]

    # Si ya contiene una pregunta fija (ej.: "¿cómo estás?"), respetamos su puntuación.
    if len(tokens) == 1 and tokens[0].startswith("¿"):
        return tokens[0]

    # Patrones comunes de LSC con pronombre YO al inicio.
    if tokens[0] == "yo" and len(tokens) >= 2:
        resto = tokens[1:]
        if resto[0] == "dolor":
            if len(resto) == 1:
                return "tengo dolor"
            parte = " ".join(resto[1:])
            parte_art = _ARTICULO_PARTE_CUERPO.get(parte, parte)
            return f"me duele {parte_art}"
        if resto[0] == "ayuda" and len(resto) == 1:
            return "necesito ayuda"
        if resto[0] == "cita" and len(resto) == 1:
            return "necesito una cita"
        if resto[0] in ("necesitar", "necesito"):
            return "necesito " + " ".join(resto[1:]) if len(resto) > 1 else "necesito ayuda"
        if resto[0] in ("querer", "quiero"):
            return "quiero " + " ".join(resto[1:]) if len(resto) > 1 else "quiero esto"
        if resto[0] in ("poder", "puedo"):
            return "puedo " + " ".join(resto[1:]) if len(resto) > 1 else "puedo"
        if resto[0] in ("entender", "entiendo"):
            return "entiendo " + " ".join(resto[1:]) if len(resto) > 1 else "entiendo"
        if resto[0] == "no" and len(resto) >= 2:
            if resto[1] in ("entender", "entiendo"):
                return "no entiendo"
            if resto[1] in ("saber", "se", "sé"):
                return "no sé"
            if resto[1] in ("poder", "puedo"):
                return "no puedo"
            if resto[1] in ("querer", "quiero"):
                return "no quiero"
        if resto[0] in _ESTAR_ADJETIVOS:
            return "estoy " + " ".join(resto)
        if resto[0] in _TENER_SUSTANTIVOS:
            sust = "sueño" if resto[0] == "sueno" else ("frío" if resto[0] == "frio" else resto[0])
            extra = " " + " ".join(resto[1:]) if len(resto) > 1 else ""
            return f"tengo {sust}{extra}"
        if resto[0] in ("sordo", "sorda"):
            return f"soy {resto[0]}"
        if resto[0] in ("llamar", "llamo") and len(resto) >= 2:
            return "me llamo " + " ".join(resto[1:])

    # Sin YO explícito: "dolor cabeza" → "me duele la cabeza".
    if tokens[0] == "dolor" and len(tokens) >= 2:
        parte = " ".join(tokens[1:])
        return f"me duele {_ARTICULO_PARTE_CUERPO.get(parte, parte)}"

    # Preguntas por palabra interrogativa (ej.: "medicina donde comprar" → "¿dónde comprar medicina?").
    for i, tok in enumerate(tokens):
        base_tok = tok.strip("¿?")
        if base_tok in _INTERROGATIVAS:
            con_tilde = _INTERROGATIVAS[base_tok]
            nuevos = list(tokens)
            nuevos[i] = con_tilde
            # Si la interrogativa está en medio/final (orden típico LSC), la movemos al inicio.
            if i > 0:
                reordenados = [nuevos[i]] + nuevos[i + 1 :] + nuevos[:i]
                return "¿" + " ".join(reordenados).strip("¿?") + "?"
            return "¿" + " ".join(nuevos).strip("¿?") + "?"

    return unido


def respaldo(glosas: tuple[str, ...]) -> str:
    """Convierte glosas LSC en una frase natural en español sin guiones bajos cuando no hay LLM externo."""
    limpias = [_limpiar_glosa(g) for g in glosas if g.strip()]
    if not limpias:
        return ""

    prefijos: list[str] = []
    sufijos: list[str] = []
    cuerpo = list(limpias)

    # Extrae saludos iniciales (ej.: HOLA + COMO_ESTAS → "Hola, ¿cómo estás?").
    while cuerpo and cuerpo[0] in _SALUDOS and len(cuerpo) > 1:
        prefijos.append(cuerpo.pop(0))

    # Extrae cortesía final (ej.: ... + GRACIAS / POR_FAVOR).
    while cuerpo and cuerpo[-1] in _CORTESIA_FINAL and len(cuerpo) > 1:
        sufijos.insert(0, cuerpo.pop())

    clausula = _transformar_clausula(cuerpo)

    partes: list[str] = []
    if prefijos:
        partes.append(", ".join(prefijos))
    if clausula:
        partes.append(clausula)
    if sufijos:
        partes.append(", ".join(sufijos))

    resultado = ", ".join(p for p in partes if p).strip()
    resultado = re.sub(r"\?\s*,\s*", "? ", resultado)
    resultado = _capitalizar_frase(resultado)

    if resultado and not resultado.endswith((".", "?", "!")):
        resultado += "."
    return resultado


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
        try:
            frase = _llamar_gemini(clave)
        except Exception as exc:  # noqa: BLE001
            log.warning("Gemini no respondió (%s); se usa el motor offline", type(exc).__name__)
            frase = None
    if frase is None:
        return Frase(frase=respaldo(clave), origen="respaldo")
    _a_cache(clave, frase)
    return Frase(frase=frase, origen="openrouter")
