"""Motores STT en la nube opcionales (Groq Whisper v3 Turbo, OpenAI Transcribe y Deepgram Nova-3 Streaming).

Se activan solo cuando el usuario configura una API key en Ajustes → Claves API.
Si falla la red o la clave, el router cae automáticamente al motor nativo local (Moonshine / Vosk).
"""
from __future__ import annotations

import asyncio
import io
import json
import logging
import wave
from typing import Any
from urllib.parse import urlencode

import httpx

from backend.lsc.stt_vosk import normalizar_terminos_ingles

log = logging.getLogger(__name__)

_PROMPT_BILINGUE_WHISPER = (
    "Comandos en español con nombres de aplicaciones en inglés: "
    "Google Chrome, Microsoft Edge, Google Meet, Visual Studio Code, VS Code, "
    "Spotify, Discord, WhatsApp, YouTube, PowerPoint, Word, Excel, Paint, "
    "PowerShell, OBS Studio, Notion, Figma, Canva, Steam, ChatGPT, Claude, Gemini, Loto, Iris."
)


def pcm16_a_wav_bytes(pcm: bytes, frecuencia: int = 16000) -> bytes:
    """Envuelve audio PCM Int16 mono en un contenedor WAV en memoria."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(frecuencia)
        wav.writeframes(pcm)
    return buf.getvalue()


async def transcribir_audio_http(
    proveedor: str,
    api_key: str,
    pcm: bytes,
    frecuencia: int = 16000,
) -> str:
    """Transcribe un segmento PCM Int16 mono usando Groq Whisper v3 Turbo o OpenAI Transcribe."""
    if not pcm or len(pcm) < 3200:  # < 100 ms
        return ""
    clave = api_key.strip()
    if not clave:
        raise RuntimeError(f"Falta la clave API de {proveedor}.")

    if proveedor == "groq":
        url = "https://api.groq.com/openai/v1/audio/transcriptions"
        modelo = "whisper-large-v3-turbo"
    elif proveedor == "openai":
        url = "https://api.openai.com/openai/v1/audio/transcriptions"
        modelo = "gpt-4o-mini-transcribe"
    else:
        raise RuntimeError(f"Proveedor STT HTTP no soportado: {proveedor}")

    wav_bytes = pcm16_a_wav_bytes(pcm, frecuencia=frecuencia)
    headers = {"Authorization": f"Bearer {clave}"}
    data = {
        "model": modelo,
        "language": "es",
        "prompt": _PROMPT_BILINGUE_WHISPER,
        "response_format": "json",
        "temperature": "0",
    }
    files = {"file": ("audio.wav", wav_bytes, "audio/wav")}

    async with httpx.AsyncClient(timeout=12.0) as cliente:
        resp = await cliente.post(url, headers=headers, data=data, files=files)
        if resp.status_code == 400 and proveedor == "openai":
            # Respaldo automático a whisper-1 si la cuenta no tiene habilitado gpt-4o-mini-transcribe.
            data["model"] = "whisper-1"
            resp = await cliente.post(url, headers=headers, data=data, files=files)
        resp.raise_for_status()
        cuerpo = resp.json()

    texto = str(cuerpo.get("text", "") or "").strip()
    return normalizar_terminos_ingles(texto) if texto else ""


class PuenteDeepgramStreaming:
    """Cliente WebSocket de Deepgram Nova-3 Streaming (ES + EN simultáneos en tiempo real)."""

    def __init__(self, api_key: str, frecuencia: int = 16000) -> None:
        self._api_key = api_key.strip()
        self._frecuencia = frecuencia
        self._ws: Any | None = None
        self._tarea_lectura: asyncio.Task[None] | None = None
        self._cola: asyncio.Queue[tuple[str, str] | None] = asyncio.Queue()
        self._silenciar = False

    async def conectar(self) -> None:
        import websockets  # type: ignore[import-untyped]

        params = urlencode(
            {
                "model": "nova-3",
                "language": "multi",
                "encoding": "linear16",
                "sample_rate": str(self._frecuencia),
                "channels": "1",
                "interim_results": "true",
                "punctuate": "true",
                "smart_format": "true",
                "endpointing": "380",
            }
        )
        url = f"wss://api.deepgram.com/v1/listen?{params}"
        self._ws = await websockets.connect(
            url,
            additional_headers={"Authorization": f"Token {self._api_key}"},
            open_timeout=8,
            ping_interval=15,
        )
        self._tarea_lectura = asyncio.create_task(self._bucle_lectura())

    async def _bucle_lectura(self) -> None:
        ws = self._ws
        if ws is None:
            return
        try:
            async for crudo in ws:
                if not isinstance(crudo, str) or self._silenciar:
                    continue
                try:
                    msg = json.loads(crudo)
                except Exception:  # noqa: BLE001
                    continue
                if msg.get("type") != "Results":
                    continue
                alts = (msg.get("channel") or {}).get("alternatives") or []
                if not alts:
                    continue
                texto = normalizar_terminos_ingles(str(alts[0].get("transcript", "") or "").strip())
                if not texto:
                    continue
                es_final = bool(msg.get("is_final") or msg.get("speech_final"))
                await self._cola.put(("final" if es_final else "parcial", texto))
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            log.warning("Conexión Deepgram cerrada: %s", exc)
        finally:
            await self._cola.put(None)

    async def enviar_pcm(self, datos: bytes) -> None:
        if self._ws is not None and datos:
            await self._ws.send(datos)

    async def reiniciar(self) -> None:
        """Limpia eventos pendientes en cola durante pausa anti-eco o cancelación con Esc."""
        self._silenciar = True
        while not self._cola.empty():
            try:
                self._cola.get_nowait()
            except asyncio.QueueEmpty:
                break
        await asyncio.sleep(0.05)
        self._silenciar = False

    def obtener_cola(self) -> asyncio.Queue[tuple[str, str] | None]:
        return self._cola

    async def cerrar(self) -> None:
        self._silenciar = True
        if self._ws is not None:
            try:
                await self._ws.send(json.dumps({"type": "CloseStream"}))
            except Exception:  # noqa: BLE001
                pass
            try:
                await self._ws.close()
            except Exception:  # noqa: BLE001
                pass
            self._ws = None
        if self._tarea_lectura is not None:
            self._tarea_lectura.cancel()
            try:
                await self._tarea_lectura
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
            self._tarea_lectura = None
