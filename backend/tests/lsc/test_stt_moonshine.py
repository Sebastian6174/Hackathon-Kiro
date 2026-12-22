from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.lsc import stt_moonshine, stt_nube, stt_vosk


class _StreamFalso:
    def __init__(self, respuestas: list[list[tuple[str, str]]]) -> None:
        self._respuestas = list(respuestas)
        self._listeners: list[Any] = []
        self.iniciado = False
        self.cerrado = False
        self.bloques = 0

    def add_listener(self, listener: Any) -> None:
        self._listeners.append(listener)

    def start(self) -> None:
        self.iniciado = True

    def add_audio(self, _muestras: list[float], _sr: int) -> None:
        self.bloques += 1
        if not self._respuestas:
            return
        lote = self._respuestas.pop(0)
        for tipo, texto in lote:
            ev = SimpleNamespace(line=SimpleNamespace(text=texto))
            for listener in self._listeners:
                if tipo == "parcial":
                    listener.on_line_text_changed(ev)
                elif tipo == "final":
                    listener.on_line_completed(ev)

    def close(self) -> None:
        self.cerrado = True


class _TranscriptorFalso:
    def __init__(self, respuestas: list[list[tuple[str, str]]]) -> None:
        self._respuestas = respuestas
        self.streams: list[_StreamFalso] = []

    def create_stream(self, update_interval: float = 0.22) -> _StreamFalso:
        _ = update_interval
        st = _StreamFalso(self._respuestas)
        self.streams.append(st)
        return st


def test_sesion_moonshine_emite_parciales_y_finales_y_reinicia() -> None:
    tr = _TranscriptorFalso(
        [
            [("parcial", "abre gugol crom")],
            [("final", "abre gugol crom por favor")],
        ]
    )
    sesion = stt_moonshine.SesionMoonshine(tr, motor="moonshine-small-es")

    ev1 = sesion.procesar_pcm(b"\x00\x01" * 160)
    assert ev1 == [("parcial", "abre Google Chrome")]

    ev2 = sesion.procesar_pcm(b"\x00\x02" * 160)
    assert ev2 == [("final", "abre Google Chrome por favor")]

    sesion.reiniciar()
    assert tr.streams[0].cerrado is True
    assert len(tr.streams) == 2
    assert tr.streams[1].iniciado is True

    sesion.cerrar()
    assert tr.streams[1].cerrado is True


def test_ws_escuchar_usa_moonshine_y_envia_parcial_y_final(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tr = _TranscriptorFalso(
        [
            [("parcial", "hola mundo")],
            [("final", "hola mundo desde iris")],
        ]
    )
    sesion = stt_moonshine.SesionMoonshine(tr, motor="moonshine-small-es")
    monkeypatch.setattr(stt_moonshine, "crear_sesion", lambda _sr=16000: sesion)

    with cliente.websocket_connect("/voz/escuchar") as ws:
        listo = ws.receive_json()
        assert listo == {"tipo": "listo", "motor": "moonshine-small-es"}

        ws.send_bytes(b"\x00\x00" * 160)
        assert ws.receive_json() == {"tipo": "parcial", "texto": "hola mundo"}

        ws.send_bytes(b"\x00\x00" * 160)
        assert ws.receive_json() == {"tipo": "final", "texto": "hola mundo desde iris"}


def test_ws_escuchar_cae_a_vosk_si_moonshine_no_esta_disponible(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def falla_moonshine(_sr: int = 16000) -> Any:
        raise RuntimeError("sin modelo")

    class _VoskFalso:
        def AcceptWaveform(self, _datos: bytes) -> bool:
            return True

        def Result(self) -> str:
            return '{"text": "respaldo vosk"}'

        def PartialResult(self) -> str:
            return '{"partial": ""}'

        def Reset(self) -> None:
            pass

    monkeypatch.setattr(stt_moonshine, "crear_sesion", falla_moonshine)
    monkeypatch.setattr(stt_vosk, "crear_reconocedor", lambda _sr=16000: _VoskFalso())

    with cliente.websocket_connect("/voz/escuchar") as ws:
        assert ws.receive_json() == {"tipo": "listo", "motor": "vosk-es"}
        ws.send_bytes(b"\x00\x00" * 160)
        assert ws.receive_json() == {"tipo": "final", "texto": "respaldo vosk"}


def test_normalizar_apps_bilingues_es_en_sin_danar_espanol() -> None:
    assert stt_vosk.normalizar_terminos_ingles("abre aviso al estudio code") == "abre Visual Studio Code"
    assert stt_vosk.normalizar_terminos_ingles("abre microsoft air y fairfox") == "abre Microsoft Edge y Firefox"
    assert stt_vosk.normalizar_terminos_ingles("cierra espotifai y abre breiv") == "cierra Spotify y abre Brave"
    assert stt_vosk.normalizar_terminos_ingles("abre la carpeta por favor") == "abre la carpeta por favor"
    terminos = stt_vosk.construir_terminos_clave_bilingues(maximo=85)
    assert "Google Chrome" in terminos
    assert "Visual Studio Code" in terminos
    assert "Microsoft Edge" in terminos
    assert all("," not in t for t in terminos)


def test_ws_escuchar_con_groq_refina_frase_final_en_nube(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tr = _TranscriptorFalso(
        [
            [("parcial", "abre visual")],
            [("final", "abre visual estudio")],
        ]
    )
    sesion = stt_moonshine.SesionMoonshine(tr, motor="moonshine-small-es")
    monkeypatch.setattr(stt_moonshine, "crear_sesion", lambda _sr=16000: sesion)

    llamadas: list[tuple[str, str, int]] = []

    async def falso_http(proveedor: str, api_key: str, pcm: bytes, frecuencia: int = 16000) -> str:
        llamadas.append((proveedor, api_key, len(pcm)))
        assert frecuencia == 16000
        return "abre Visual Studio Code"

    monkeypatch.setattr(stt_nube, "transcribir_audio_http", falso_http)

    with cliente.websocket_connect("/voz/escuchar?proveedor=groq") as ws:
        ws.send_json({"accion": "configurar", "proveedor": "groq", "api_key": "gsk_test_123"})
        assert ws.receive_json() == {"tipo": "listo", "motor": "groq-stt"}

        # Envía suficiente PCM (>6400 bytes) para disparar el refinado HTTP
        ws.send_bytes(b"\x01\x00" * 2000)
        assert ws.receive_json() == {"tipo": "parcial", "texto": "abre visual"}

        ws.send_bytes(b"\x01\x00" * 2000)
        assert ws.receive_json() == {"tipo": "final", "texto": "abre Visual Studio Code"}

    assert len(llamadas) == 1
    assert llamadas[0][0] == "groq"
    assert llamadas[0][1] == "gsk_test_123"
