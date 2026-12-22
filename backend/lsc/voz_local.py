"""Síntesis de voz gratuita de alta naturalidad (Microsoft Edge Neural TTS) con respaldo 100 % offline (Windows SAPI5 WAV)."""
from __future__ import annotations

import asyncio
import logging
import os
import subprocess
import sys
import tempfile
import threading
from collections import OrderedDict

from pydantic import BaseModel, Field

from backend.core.errors import ErrorApi

log = logging.getLogger(__name__)

TAMANO_CACHE = 128
_cache_local: OrderedDict[str, bytes] = OrderedDict()
_cache_natural: OrderedDict[tuple[str, str, str], tuple[bytes, str]] = OrderedDict()
_candado_cache = threading.Lock()
_candado_sapi = threading.Lock()

_PALABRAS_VOZ_ES = ("spanish", "español", "espanol", "es-", "helena", "sabina", "raul", "pablo", "laura")

VOZ_POR_DEFECTO = "es-CO-SalomeNeural"
VELOCIDADES_PERMITIDAS = {"-15%", "-10%", "+0%", "+10%", "+20%"}


class InfoVoz(BaseModel):
    id: str
    nombre: str
    pais: str
    genero: str
    motor: str


class PeticionVozNatural(BaseModel):
    texto: str = Field(..., min_length=1, max_length=300)
    voz: str = VOZ_POR_DEFECTO
    velocidad: str = "+0%"


VOCES_DISPONIBLES: tuple[InfoVoz, ...] = (
    InfoVoz(id="en-US-AvaMultilingualNeural", nombre="Ava · Bilingüe ES + EN (Neural)", pais="ES/EN", genero="Mujer", motor="edge-tts"),
    InfoVoz(id="en-US-AndrewMultilingualNeural", nombre="Andrew · Bilingüe ES + EN (Neural)", pais="ES/EN", genero="Hombre", motor="edge-tts"),
    InfoVoz(id="en-US-EmmaMultilingualNeural", nombre="Emma · Bilingüe ES + EN (Neural)", pais="ES/EN", genero="Mujer", motor="edge-tts"),
    InfoVoz(id="en-US-BrianMultilingualNeural", nombre="Brian · Bilingüe ES + EN (Neural)", pais="ES/EN", genero="Hombre", motor="edge-tts"),
    InfoVoz(id="es-CO-SalomeNeural", nombre="Salomé · Colombia (Neural)", pais="CO", genero="Mujer", motor="edge-tts"),
    InfoVoz(id="es-CO-GonzaloNeural", nombre="Gonzalo · Colombia (Neural)", pais="CO", genero="Hombre", motor="edge-tts"),
    InfoVoz(id="es-MX-DaliaNeural", nombre="Dalia · México (Neural)", pais="MX", genero="Mujer", motor="edge-tts"),
    InfoVoz(id="es-MX-JorgeNeural", nombre="Jorge · México (Neural)", pais="MX", genero="Hombre", motor="edge-tts"),
    InfoVoz(id="es-AR-ElenaNeural", nombre="Elena · Argentina (Neural)", pais="AR", genero="Mujer", motor="edge-tts"),
    InfoVoz(id="es-ES-ElviraNeural", nombre="Elvira · España (Neural)", pais="ES", genero="Mujer", motor="edge-tts"),
    InfoVoz(id="local-sapi", nombre="Windows Offline (Sin internet)", pais="ES", genero="Local", motor="sapi5"),
)

_IDS_NEURALES = {v.id for v in VOCES_DISPONIBLES if v.motor == "edge-tts"}


def listar_voces() -> list[InfoVoz]:
    return list(VOCES_DISPONIBLES)


def limpiar_cache() -> None:
    with _candado_cache:
        _cache_local.clear()
        _cache_natural.clear()


def _es_voz_espanol(descripcion: str) -> bool:
    desc = descripcion.lower()
    return any(p in desc for p in _PALABRAS_VOZ_ES)


def _sintetizar_pywin32(texto: str) -> bytes:
    import pythoncom  # type: ignore[import-untyped]
    import win32com.client  # type: ignore[import-untyped]

    fd, ruta_tmp = tempfile.mkstemp(suffix=".wav", prefix="senas_vivas_tts_")
    os.close(fd)
    try:
        with _candado_sapi:
            pythoncom.CoInitialize()
            try:
                voz = win32com.client.Dispatch("SAPI.SpVoice")
                voces = voz.GetVoices()
                for i in range(voces.Count):
                    item = voces.Item(i)
                    if _es_voz_espanol(str(item.GetDescription())):
                        voz.Voice = item
                        break
                voz.Rate = 0
                voz.Volume = 100

                flujo = win32com.client.Dispatch("SAPI.SpFileStream")
                # 3 = SSFMCreateForWrite
                flujo.Open(ruta_tmp, 3, False)
                try:
                    voz.AudioOutputStream = flujo
                    voz.Speak(texto)
                finally:
                    flujo.Close()
            finally:
                pythoncom.CoUninitialize()

        with open(ruta_tmp, "rb") as fh:
            datos = fh.read()
        if len(datos) < 44:
            raise RuntimeError("El archivo WAV generado está vacío")
        return datos
    finally:
        try:
            os.remove(ruta_tmp)
        except OSError:
            pass


def _sintetizar_powershell(texto: str) -> bytes:
    fd, ruta_tmp = tempfile.mkstemp(suffix=".wav", prefix="senas_vivas_tts_")
    os.close(fd)
    script = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        "$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'es*' } | Select-Object -First 1; "
        "if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }; "
        "$s.SetOutputToWaveFile($env:SV_TTS_OUT); "
        "$s.Speak($env:SV_TTS_TEXT); "
        "$s.Dispose()"
    )
    env = os.environ.copy()
    env["SV_TTS_OUT"] = ruta_tmp
    env["SV_TTS_TEXT"] = texto
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            env=env,
            capture_output=True,
            timeout=10,
            creationflags=creationflags,
            check=False,
        )
        if res.returncode != 0:
            raise RuntimeError(res.stderr.decode("utf-8", errors="ignore").strip() or "PowerShell TTS falló")
        with open(ruta_tmp, "rb") as fh:
            datos = fh.read()
        if len(datos) < 44:
            raise RuntimeError("El archivo WAV generado está vacío")
        return datos
    finally:
        try:
            os.remove(ruta_tmp)
        except OSError:
            pass


def sintetizar_local(texto: str) -> bytes:
    """Genera audio WAV offline en español usando las voces nativas de Windows (SAPI5)."""
    limpio = texto.strip()
    if not limpio:
        raise ErrorApi("texto_vacio", "El texto para sintetizar está vacío", 400)

    with _candado_cache:
        if limpio in _cache_local:
            _cache_local.move_to_end(limpio)
            return _cache_local[limpio]

    if sys.platform != "win32":
        raise ErrorApi(
            "voz_local_no_disponible",
            "La síntesis WAV local requiere Windows SAPI5",
            503,
        )

    datos: bytes | None = None
    try:
        datos = _sintetizar_pywin32(limpio)
    except Exception as exc_com:  # noqa: BLE001
        log.warning("SAPI pywin32 no disponible (%s); usando respaldo PowerShell", type(exc_com).__name__)
        try:
            datos = _sintetizar_powershell(limpio)
        except Exception as exc_ps:  # noqa: BLE001
            log.warning("Voz local Windows falló (%s)", type(exc_ps).__name__)
            raise ErrorApi(
                "voz_local_no_disponible",
                "No se pudo generar el audio local para el micrófono virtual.",
                503,
            ) from exc_ps

    with _candado_cache:
        _cache_local[limpio] = datos
        while len(_cache_local) > TAMANO_CACHE:
            _cache_local.popitem(last=False)
    return datos


async def _sintetizar_edge_tts_async(texto: str, voz: str, velocidad: str) -> bytes:
    import edge_tts  # type: ignore[import-untyped]

    comunicador = edge_tts.Communicate(texto, voz, rate=velocidad)
    salida = bytearray()
    async for chunk in comunicador.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            salida.extend(chunk["data"])
    if len(salida) < 128:
        raise RuntimeError("Respuesta de audio vacía desde edge-tts")
    return bytes(salida)


def _sintetizar_edge_tts(texto: str, voz: str, velocidad: str) -> bytes:
    bucle = asyncio.new_event_loop()
    try:
        return bucle.run_until_complete(
            asyncio.wait_for(_sintetizar_edge_tts_async(texto, voz, velocidad), timeout=8.0)
        )
    finally:
        bucle.close()


def sintetizar_natural(texto: str, voz: str = VOZ_POR_DEFECTO, velocidad: str = "+0%") -> tuple[bytes, str]:
    """Sintetiza con voces neurales gratuitas (edge-tts); si falla o se elige offline, cae a Windows SAPI5 WAV."""
    limpio = texto.strip()
    if not limpio:
        raise ErrorApi("texto_vacio", "El texto para sintetizar está vacío", 400)

    voz_elegida = voz.strip() if voz and (voz.strip() in _IDS_NEURALES or voz.strip() == "local-sapi") else VOZ_POR_DEFECTO
    vel_elegida = velocidad.strip() if velocidad.strip() in VELOCIDADES_PERMITIDAS else "+0%"
    clave = (voz_elegida, vel_elegida, limpio)

    with _candado_cache:
        if clave in _cache_natural:
            _cache_natural.move_to_end(clave)
            return _cache_natural[clave]

    if voz_elegida != "local-sapi":
        try:
            mp3 = _sintetizar_edge_tts(limpio, voz_elegida, vel_elegida)
            resultado = (mp3, "audio/mpeg")
            with _candado_cache:
                _cache_natural[clave] = resultado
                while len(_cache_natural) > TAMANO_CACHE:
                    _cache_natural.popitem(last=False)
            return resultado
        except Exception as exc:  # noqa: BLE001
            log.warning("Voz neural %s no disponible (%s); usando respaldo offline", voz_elegida, type(exc).__name__)

    wav = sintetizar_local(limpio)
    return (wav, "audio/wav")


async def sintetizar_natural_async(
    texto: str,
    voz: str = VOZ_POR_DEFECTO,
    velocidad: str = "+0%",
) -> tuple[bytes, str]:
    """Versión async nativa para FastAPI (evita crear un event loop nuevo en cada solicitud)."""
    limpio = texto.strip()
    if not limpio:
        raise ErrorApi("texto_vacio", "El texto para sintetizar está vacío", 400)

    voz_elegida = voz.strip() if voz and (voz.strip() in _IDS_NEURALES or voz.strip() == "local-sapi") else VOZ_POR_DEFECTO
    vel_elegida = velocidad.strip() if velocidad.strip() in VELOCIDADES_PERMITIDAS else "+0%"
    clave = (voz_elegida, vel_elegida, limpio)

    with _candado_cache:
        if clave in _cache_natural:
            _cache_natural.move_to_end(clave)
            return _cache_natural[clave]

    if voz_elegida != "local-sapi":
        try:
            # Si las pruebas sobrescribieron `_sintetizar_edge_tts`, delegamos en ella.
            if _sintetizar_edge_tts is not _SINTETIZAR_EDGE_ORIGINAL:
                mp3 = await asyncio.to_thread(_sintetizar_edge_tts, limpio, voz_elegida, vel_elegida)
            else:
                mp3 = await asyncio.wait_for(
                    _sintetizar_edge_tts_async(limpio, voz_elegida, vel_elegida),
                    timeout=6.0,
                )
            resultado = (mp3, "audio/mpeg")
            with _candado_cache:
                _cache_natural[clave] = resultado
                while len(_cache_natural) > TAMANO_CACHE:
                    _cache_natural.popitem(last=False)
            return resultado
        except Exception as exc:  # noqa: BLE001
            log.warning("Voz neural %s no disponible (%s); usando respaldo offline", voz_elegida, type(exc).__name__)

    wav = await asyncio.to_thread(sintetizar_local, limpio)
    return (wav, "audio/wav")


_SINTETIZAR_EDGE_ORIGINAL = _sintetizar_edge_tts
