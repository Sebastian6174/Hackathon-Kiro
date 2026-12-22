"""Reconocimiento de voz 100 % offline en español (respaldo Vosk) y normalizador bilingüe ES/EN para apps.

No depende de paquetes de idioma de Windows ni de conexión a internet.
"""
from __future__ import annotations

import difflib
import json
import logging
import os
import re
import threading
import unicodedata
from pathlib import Path
from typing import Any

from backend.core import memoria
from backend.core.config import obtener_config

log = logging.getLogger(__name__)

# Términos clave bilingües (inglés y español) para sesgar el decodificador neuronal (Moonshine)
# y resolver nombres reales de aplicaciones populares.
APPS_BILINGUES_BASE: tuple[str, ...] = (
    "Google Chrome",
    "Microsoft Edge",
    "Google Meet",
    "Visual Studio Code",
    "VS Code",
    "PowerPoint",
    "Microsoft Word",
    "Word",
    "Excel",
    "OneNote",
    "OneDrive",
    "Outlook",
    "Microsoft Teams",
    "Teams",
    "Paint",
    "Notepad",
    "PowerShell",
    "Terminal",
    "YouTube",
    "YouTube Music",
    "Spotify",
    "WhatsApp",
    "Telegram",
    "Discord",
    "Slack",
    "Zoom",
    "Brave",
    "Firefox",
    "Opera",
    "Gmail",
    "Google Drive",
    "Google Docs",
    "Google Sheets",
    "Notion",
    "Obsidian",
    "Figma",
    "Canva",
    "Photoshop",
    "Illustrator",
    "Premiere",
    "Blender",
    "OBS Studio",
    "Audacity",
    "VLC",
    "Steam",
    "Minecraft",
    "Roblox",
    "Valorant",
    "ChatGPT",
    "Claude",
    "Gemini",
    "Ollama",
    "Copilot",
    "Cursor",
    "GitHub",
    "Docker",
    "Postman",
    "Netflix",
    "Twitch",
    "Instagram",
    "TikTok",
    "LinkedIn",
    "Loto",
    "Iris",
)

# Normalización fonética ES → EN para apps y términos en inglés dictados a modelos entrenados en español.
_REEMPLAZOS_BILINGUES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(?:maicrosoft|microsof|microsoft)\s+(?:ech|etch|eds|es|ex|er|air|edge)\b", re.I), "Microsoft Edge"),
    (re.compile(r"\b(?:maicrosoft|microsof|microsoft)\s+(?:tims|tins|teams)\b", re.I), "Microsoft Teams"),
    (re.compile(r"\b(?:maicrosoft|microsof|microsoft)\s+(?:guor|uord|word)\b", re.I), "Microsoft Word"),
    (re.compile(r"\b(?:gugol|gugel|gugul|google)\s+(?:mit|mid|met|meet)\b", re.I), "Google Meet"),
    (re.compile(r"\b(?:gugol|gugel|gugul|google)\s+(?:crom|cron|crome|cromo|chrome)\b", re.I), "Google Chrome"),
    (re.compile(r"\b(?:gugol|gugel|gugul|google)\s+(?:draiv|draif|drive)\b", re.I), "Google Drive"),
    (re.compile(r"\b(?:gugol|gugel|gugul|google)\s+(?:docs|dox)\b", re.I), "Google Docs"),
    (re.compile(r"\b(?:gugol|gugel|gugul|google)\s+(?:chits|shits|sheets)\b", re.I), "Google Sheets"),
    (
        re.compile(
            r"\b(?:visual|bisual|aviso\s+al|visu\s*al)\s+(?:estudio|studio)\s+(?:coud|cod|cout|code)\b",
            re.I,
        ),
        "Visual Studio Code",
    ),
    (re.compile(r"\b(?:vies|bies|vi\s*es|vs)\s*(?:coud|cod|code)\b", re.I), "VS Code"),
    (re.compile(r"\b(?:pauer|power)\s*(?:poin|point)\b", re.I), "PowerPoint"),
    (re.compile(r"\b(?:pauer|power)\s*(?:chel|shel|shell)\b", re.I), "PowerShell"),
    (re.compile(r"\b(?:chat)\s*(?:ge\s*pe\s*te|gepete|je\s*pe\s*te|gpt)\b", re.I), "ChatGPT"),
    (re.compile(r"\b(?:yutub|yutube|yu\s*tub|youtube)\s+(?:miusic|miusik|music)\b", re.I), "YouTube Music"),
    (re.compile(r"\b(?:yutub|yutube|yu\s*tub|youtube)\b", re.I), "YouTube"),
    (re.compile(r"\b(?:guatsap|wasap|uatsap|guasa|whatsapp)\b", re.I), "WhatsApp"),
    (re.compile(r"\b(?:espotifai|espotifi|spotifai|spotify)\b", re.I), "Spotify"),
    (re.compile(r"\b(?:discor|diskor|discord)\b", re.I), "Discord"),
    (re.compile(r"\b(?:peint|pein|paint)\b", re.I), "Paint"),
    (re.compile(r"\b(?:guor|uord|word)\b", re.I), "Word"),
    (re.compile(r"\b(?:ecsel|exel|excel)\b", re.I), "Excel"),
    (re.compile(r"\b(?:paiton|piton|python)\b", re.I), "Python"),
    (re.compile(r"\b(?:guit\s*jab|git\s*jab|guitjab|gijab|github)\b", re.I), "GitHub"),
    (re.compile(r"\b(?:tims|teams)\b", re.I), "Teams"),
    (re.compile(r"\b(?:crom|crome|chrome)\b", re.I), "Chrome"),
    (re.compile(r"\b(?:breiv|breif|brave)\b", re.I), "Brave"),
    (re.compile(r"\b(?:fairfox|fayerfox|firefocs|firefox)\b", re.I), "Firefox"),
    (re.compile(r"\b(?:maincraf|maincraft|minecraft)\b", re.I), "Minecraft"),
    (re.compile(r"\b(?:o\s*be\s*ese|obs)\s*(?:estudio|studio)\b", re.I), "OBS Studio"),
    (re.compile(r"\b(?:o\s*be\s*ese|obs)\b", re.I), "OBS"),
    (re.compile(r"\b(?:ge\s*mail|yimail|yimeil|gmail)\b", re.I), "Gmail"),
    (re.compile(r"\b(?:autluk|autluc|outlook)\b", re.I), "Outlook"),
    (re.compile(r"\b(?:guan\s*draiv|uan\s*draiv|onedrive)\b", re.I), "OneDrive"),
    (re.compile(r"\b(?:guan\s*nout|uan\s*nout|onenote)\b", re.I), "OneNote"),
    (re.compile(r"\b(?:nouchon|noshon|notion)\b", re.I), "Notion"),
    (re.compile(r"\b(?:eslac|slac|slack)\b", re.I), "Slack"),
    (re.compile(r"\b(?:estim|istim|steam)\b", re.I), "Steam"),
    (re.compile(r"\b(?:fotosho|fotoshop|photoshop)\b", re.I), "Photoshop"),
    (re.compile(r"\b(?:canba|kanva|canva)\b", re.I), "Canva"),
    (re.compile(r"\b(?:fima|figma)\b", re.I), "Figma"),
    (re.compile(r"\b(?:clod|claud|claude)\b", re.I), "Claude"),
    (re.compile(r"\b(?:yemini|yeminy|gemini)\b", re.I), "Gemini"),
    (re.compile(r"\b(?:olama|ollama)\b", re.I), "Ollama"),
    (re.compile(r"\b(?:copailot|copiloto|copilot)\b", re.I), "Copilot"),
    (re.compile(r"\b(?:tich|tuich|twitch)\b", re.I), "Twitch"),
    (re.compile(r"\b(?:neflis|netflis|netflix)\b", re.I), "Netflix"),
    (re.compile(r"\b(?:tictoc|tiktoc|tiktok)\b", re.I), "TikTok"),
    (re.compile(r"\b(?:noudpad|notpad|notepad)\b", re.I), "Notepad"),
    (re.compile(r"\b(?:ve\s*ele\s*ce|vlc)\b", re.I), "VLC"),
    (re.compile(r"\b(?:doker|docker)\b", re.I), "Docker"),
)

_VERBO_APP_RE = re.compile(
    r"\b(?P<verbo>abre|abrir|abrí|cierra|cerrar|inicia|iniciar|ejecuta|ejecutar|enfoca|enfocar|cambia\s+a|entra\s+a|busca\s+en)\s+"
    r"(?P<destino>[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+(?:\s+[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+){0,2})",
    re.I,
)

# Palabras comunes en español que nunca deben convertirse a nombres de apps tras "abre/cierra...".
_PALABRAS_COMUNES_ES = frozenset(
    {
        "el",
        "la",
        "los",
        "las",
        "un",
        "una",
        "unos",
        "unas",
        "mi",
        "mis",
        "tu",
        "tus",
        "este",
        "esta",
        "eso",
        "esa",
        "archivo",
        "carpeta",
        "ventana",
        "pagina",
        "pestana",
        "correo",
        "documento",
        "imagen",
        "video",
        "musica",
        "puerta",
        "todo",
        "aqui",
        "por",
        "favor",
    }
)

_EXCLUIR_ACCESO_DIRECTO = re.compile(
    r"uninstall|desinstalar|readme|leeme|help|ayuda|manual|license|licencia|updater|setup|installer|website|documentation",
    re.I,
)

_apps_instaladas_cache: tuple[str, ...] | None = None
_apps_lock = threading.Lock()


def _clave_fonetica(texto: str) -> str:
    """Reduce un nombre de app a una forma fonética compartida entre pronunciación española e inglesa."""
    sin_tildes = "".join(
        c for c in unicodedata.normalize("NFD", texto.lower()) if unicodedata.category(c) != "Mn"
    )
    limpio = re.sub(r"[^a-z0-9\s]", " ", sin_tildes)
    limpio = re.sub(r"\s+", " ", limpio).strip()
    # Equivalencias fonéticas frecuentes ES ↔ EN
    limpio = limpio.replace("ph", "f").replace("ck", "k").replace("qu", "k").replace("ch", "x")
    limpio = limpio.replace("sh", "x").replace("ll", "y").replace("v", "b").replace("z", "s")
    limpio = limpio.replace("w", "u").replace("h", "")
    limpio = re.sub(r"(.)\1+", r"\1", limpio)
    return limpio.strip()


def descubrir_apps_instaladas(limite: int = 35) -> tuple[str, ...]:
    """Escanea los accesos directos del Menú Inicio en Windows para enriquecer el vocabulario bilingüe."""
    global _apps_instaladas_cache
    with _apps_lock:
        if _apps_instaladas_cache is not None:
            return _apps_instaladas_cache

        encontradas: list[str] = []
        vistas: set[str] = {a.lower() for a in APPS_BILINGUES_BASE}
        rutas: list[Path] = []
        for var in ("APPDATA", "PROGRAMDATA"):
            base = os.environ.get(var, "").strip()
            if base:
                p = Path(base) / "Microsoft" / "Windows" / "Start Menu" / "Programs"
                if p.is_dir():
                    rutas.append(p)

        for raiz in rutas:
            try:
                for acceso in raiz.rglob("*.lnk"):
                    nombre = acceso.stem.strip()
                    if not nombre or len(nombre) < 3 or len(nombre) > 36 or "," in nombre:
                        continue
                    if _EXCLUIR_ACCESO_DIRECTO.search(nombre):
                        continue
                    clave = nombre.lower()
                    if clave in vistas:
                        continue
                    vistas.add(clave)
                    encontradas.append(nombre)
                    if len(encontradas) >= limite:
                        break
            except Exception:  # noqa: BLE001
                continue
            if len(encontradas) >= limite:
                break

        _apps_instaladas_cache = tuple(encontradas)
        return _apps_instaladas_cache


def construir_terminos_clave_bilingues(maximo: int = 85) -> list[str]:
    """Devuelve lista curada de apps en inglés/español + apps instaladas del usuario para Moonshine."""
    combinados: list[str] = []
    vistos: set[str] = set()
    for nombre in (*APPS_BILINGUES_BASE, *descubrir_apps_instaladas(35)):
        limpio = nombre.replace(",", "").strip()
        if not limpio:
            continue
        clave = limpio.lower()
        if clave in vistos:
            continue
        vistos.add(clave)
        combinados.append(limpio)
        if len(combinados) >= maximo:
            break
    return combinados


# Conectores/preposiciones en español que no pueden quedar al final de un nombre difuso de app.
_CONECTORES_FINALES_ES = frozenset(
    {"y", "e", "o", "u", "por", "para", "en", "con", "sin", "de", "del", "a", "al", "que", "como"}
)


def _resolver_app_difusa(candidato: str) -> tuple[str, float] | None:
    """Si `candidato` coincide fonéticamente (>= 0.84) con una app conocida o instalada, devuelve `(nombre, puntaje)`."""
    palabras = [p for p in candidato.split() if p]
    if not palabras:
        return None
    primera = _clave_fonetica(palabras[0])
    ultima = _clave_fonetica(palabras[-1])
    if primera in _PALABRAS_COMUNES_ES or ultima in _CONECTORES_FINALES_ES:
        return None

    objetivo = _clave_fonetica(candidato)
    if len(objetivo) < 4:
        return None

    mejor_nombre: str | None = None
    mejor_puntaje = 0.0
    for app in (*APPS_BILINGUES_BASE, *descubrir_apps_instaladas(35)):
        clave_app = _clave_fonetica(app)
        if not clave_app or len(clave_app) < 4:
            continue
        if clave_app == objetivo:
            return app, 1.0
        ratio = difflib.SequenceMatcher(None, objetivo, clave_app).ratio()
        if ratio > mejor_puntaje:
            mejor_puntaje = ratio
            mejor_nombre = app

    if mejor_nombre and mejor_puntaje >= 0.84:
        return mejor_nombre, mejor_puntaje
    return None


def normalizar_terminos_ingles(texto: str) -> str:
    """Corrige transcripciones fonéticas ES ↔ EN hacia nombres reales de apps/herramientas."""
    salida = texto
    for patron, reemplazo in _REEMPLAZOS_BILINGUES:
        salida = patron.sub(reemplazo, salida)

    def _reemplazar_tras_verbo(match: re.Match[str]) -> str:
        verbo = match.group("verbo")
        destino = match.group("destino")
        palabras = destino.split()
        # Evalúa todos los prefijos válidos (1..3 palabras) y elige el de mayor puntaje (desempata por el más largo).
        mejor: tuple[float, int, str] | None = None
        for largo in range(1, len(palabras) + 1):
            trozo = " ".join(palabras[:largo])
            res = _resolver_app_difusa(trozo)
            if not res:
                continue
            nombre, puntaje = res
            if mejor is None or (puntaje, largo) > (mejor[0], mejor[1]):
                mejor = (puntaje, largo, nombre)
        if mejor is not None:
            _, largo, resuelto = mejor
            resto = " ".join(palabras[largo:])
            return f"{verbo} {resuelto}" + (f" {resto}" if resto else "")
        return match.group(0)

    salida = _VERBO_APP_RE.sub(_reemplazar_tras_verbo, salida)
    return salida


TIEMPO_INACTIVIDAD_DESCARGA_S = 180.0
_modelo: Any | None = None
_candado = threading.Lock()
_sesiones_activas: int = 0
_temporizador_descarga: threading.Timer | None = None


def _cancelar_temporizador_descarga() -> None:
    global _temporizador_descarga
    if _temporizador_descarga is not None:
        _temporizador_descarga.cancel()
        _temporizador_descarga = None


def descargar_modelo() -> bool:
    """Libera de RAM el modelo Vosk cuando no quedan sesiones activas."""
    global _modelo
    with _candado:
        _cancelar_temporizador_descarga()
        if _sesiones_activas > 0 or _modelo is None:
            return False
        viejo = _modelo
        _modelo = None
    del viejo
    memoria.recortar_memoria_proceso()
    log.info("Modelo Vosk descargado por inactividad para liberar RAM")
    return True


def liberar_sesion() -> None:
    """Decrementa sesiones activas de Vosk y programa descarga diferida si queda en reposo."""
    global _sesiones_activas, _temporizador_descarga
    with _candado:
        _sesiones_activas = max(0, _sesiones_activas - 1)
        _cancelar_temporizador_descarga()
        if _sesiones_activas == 0 and _modelo is not None and TIEMPO_INACTIVIDAD_DESCARGA_S > 0:
            timer = threading.Timer(TIEMPO_INACTIVIDAD_DESCARGA_S, descargar_modelo)
            timer.daemon = True
            timer.start()
            _temporizador_descarga = timer


def obtener_modelo() -> Any:
    """Carga el modelo Vosk una sola vez en memoria. Lanza RuntimeError si falta vosk o el modelo."""
    global _modelo
    with _candado:
        _cancelar_temporizador_descarga()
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
    global _sesiones_activas
    import vosk  # type: ignore[import-untyped]

    modelo = obtener_modelo()
    rec = vosk.KaldiRecognizer(modelo, float(frecuencia))
    rec.SetWords(False)
    with _candado:
        _sesiones_activas += 1
        _cancelar_temporizador_descarga()
    return rec


def extraer_texto(json_crudo: str, clave: str) -> str:
    try:
        datos = json.loads(json_crudo)
        valor = datos.get(clave, "")
        return normalizar_terminos_ingles(str(valor).strip()) if isinstance(valor, str) else ""
    except Exception:  # noqa: BLE001
        return ""
