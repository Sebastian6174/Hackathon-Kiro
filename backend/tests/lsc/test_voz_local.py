from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from backend.lsc import voz_local


@pytest.fixture(autouse=True)
def limpiar() -> Iterator[None]:
    voz_local.limpiar_cache()
    yield
    voz_local.limpiar_cache()


def test_post_voz_local_devuelve_wav_y_usa_cache(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    llamadas: list[str] = []

    def falso_tts(texto: str) -> bytes:
        llamadas.append(texto)
        return b"RIFF" + b"\x00" * 60

    monkeypatch.setattr(voz_local, "_sintetizar_pywin32", falso_tts)

    for _ in range(2):
        r = cliente.post("/voz/local", json={"texto": "Hola desde Señas Vivas"})
        assert r.status_code == 200
        assert r.headers["content-type"] == "audio/wav"
        assert r.content.startswith(b"RIFF")

    assert llamadas == ["Hola desde Señas Vivas"]


def test_post_voz_local_valida_texto_vacio(cliente: TestClient) -> None:
    assert cliente.post("/voz/local", json={"texto": ""}).status_code == 422


def test_get_voces_y_post_voz_natural_con_cache(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    r_lista = cliente.get("/voz/voces")
    assert r_lista.status_code == 200
    ids = [v["id"] for v in r_lista.json()]
    assert "es-CO-SalomeNeural" in ids
    assert "local-sapi" in ids

    llamadas: list[tuple[str, str, str]] = []

    def falso_edge(texto: str, voz: str, velocidad: str) -> bytes:
        llamadas.append((texto, voz, velocidad))
        return b"ID3" + b"\x00" * 200

    monkeypatch.setattr(voz_local, "_sintetizar_edge_tts", falso_edge)

    for _ in range(2):
        r = cliente.post(
            "/voz/natural",
            json={"texto": "Hola, ¿cómo estás?", "voz": "es-CO-GonzaloNeural", "velocidad": "+10%"},
        )
        assert r.status_code == 200
        assert r.headers["content-type"] == "audio/mpeg"
        assert r.content.startswith(b"ID3")

    assert llamadas == [("Hola, ¿cómo estás?", "es-CO-GonzaloNeural", "+10%")]


def test_post_voz_natural_respaldo_offline_si_edge_falla(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def falla_edge(_t: str, _v: str, _vel: str) -> bytes:
        raise RuntimeError("sin internet")

    monkeypatch.setattr(voz_local, "_sintetizar_edge_tts", falla_edge)
    monkeypatch.setattr(voz_local, "_sintetizar_pywin32", lambda _t: b"RIFF" + b"\x00" * 60)

    r = cliente.post("/voz/natural", json={"texto": "Hola sin internet", "voz": "es-CO-SalomeNeural"})
    assert r.status_code == 200
    assert r.headers["content-type"] == "audio/wav"
