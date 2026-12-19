# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 8. POST /voz con Polly simulado: audio y 503 si falla.
from __future__ import annotations

import io
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from backend.lsc import voz


@pytest.fixture(autouse=True)
def limpiar() -> Iterator[None]:
    voz.limpiar_cache()
    yield
    voz.limpiar_cache()


class _Polly:
    def __init__(self, falla: bool = False) -> None:
        self.falla = falla
        self.parametros: list[dict] = []

    def synthesize_speech(self, **parametros: object) -> dict:
        self.parametros.append(parametros)
        if self.falla:
            raise RuntimeError("sin credenciales")
        return {"AudioStream": io.BytesIO(b"ID3audio")}


def test_devuelve_audio_y_usa_cache(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    polly = _Polly()
    monkeypatch.setattr(voz, "obtener_cliente", lambda: polly)
    for _ in range(2):
        r = cliente.post("/voz", json={"texto": "Me duele la cabeza"})
        assert r.status_code == 200
        assert r.headers["content-type"] == "audio/mpeg"
        assert r.content == b"ID3audio"
    assert len(polly.parametros) == 1
    assert polly.parametros[0]["VoiceId"] == "Mia" and polly.parametros[0]["Engine"] == "neural"


def test_falla_de_polly_es_503(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(voz, "obtener_cliente", lambda: _Polly(falla=True))
    r = cliente.post("/voz", json={"texto": "Hola"})
    assert r.status_code == 503
    assert r.json()["codigo"] == "voz_no_disponible"


def test_texto_vacio_o_largo(cliente: TestClient) -> None:
    assert cliente.post("/voz", json={"texto": ""}).status_code == 422
    assert cliente.post("/voz", json={"texto": "a" * 301}).status_code == 422
