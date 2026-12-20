from __future__ import annotations

import json

import httpx
import pytest

from backend.core.errors import ErrorApi
from backend.lsc.api_http import PeticionApi, ejecutar_peticion_api, extraer_ruta_json


def test_extraer_ruta_json_anidada_e_indices() -> None:
    datos = {
        "fact": "Los gatos duermen 16 horas",
        "choices": [{"message": {"content": "Hola mundo"}}],
        "data": {"items": [{"valor": 42}]},
    }
    assert extraer_ruta_json(datos, "fact") == "Los gatos duermen 16 horas"
    assert extraer_ruta_json(datos, "choices.0.message.content") == "Hola mundo"
    assert extraer_ruta_json(datos, "data.items[0].valor") == "42"
    assert extraer_ruta_json(datos, "no.existe") is None


def test_ejecutar_peticion_get_y_extraer() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        assert req.method == "GET"
        assert str(req.url) == "https://ejemplo.test/dato"
        return httpx.Response(200, json={"fact": "Dato curioso", "length": 12})

    resp = ejecutar_peticion_api(
        PeticionApi(url="https://ejemplo.test/dato", metodo="GET", extraer="fact"),
        transport=httpx.MockTransport(handler),
    )
    assert resp.ok is True
    assert resp.estado == 200
    assert resp.extraido == "Dato curioso"


def test_ejecutar_peticion_post_json_y_cabeceras() -> None:
    capturado: dict[str, object] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        capturado["method"] = req.method
        capturado["auth"] = req.headers.get("authorization")
        capturado["body"] = json.loads(req.content.decode("utf-8"))
        return httpx.Response(201, json={"ok": True, "id": "abc-123"})

    resp = ejecutar_peticion_api(
        PeticionApi(
            url="https://hooks.ejemplo.test/webhook",
            metodo="POST",
            cabeceras={"Authorization": "Bearer secreto"},
            cuerpo='{"content": "Hola desde Señas Vivas"}',
            extraer="id",
        ),
        transport=httpx.MockTransport(handler),
    )
    assert resp.ok is True
    assert resp.estado == 201
    assert resp.extraido == "abc-123"
    assert capturado["method"] == "POST"
    assert capturado["auth"] == "Bearer secreto"
    assert capturado["body"] == {"content": "Hola desde Señas Vivas"}


def test_url_sin_esquema_falla_con_error_api() -> None:
    with pytest.raises(ErrorApi) as exc:
        ejecutar_peticion_api(PeticionApi(url="ftp://ejemplo.test/archivo"))
    assert exc.value.codigo == "url_invalida"
    assert exc.value.estado_http == 400


def test_cabeceras_con_ene_y_tildes_utf8() -> None:
    recibido: dict[str, bytes] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        for k, v in req.headers.raw:
            if k.lower() == b"title":
                recibido["title"] = v
        recibido["body"] = req.content
        return httpx.Response(200, text="ok")

    resp = ejecutar_peticion_api(
        PeticionApi(
            url="https://ntfy.sh/senas-vivas-samu",
            metodo="POST",
            cabeceras={"Title": "Alerta desde Señas Vivas", "Priority": "high"},
            cuerpo="Acabo de activar mi gesto 🚀",
        ),
        transport=httpx.MockTransport(handler),
    )
    assert resp.ok is True
    assert recibido["title"] == "Alerta desde Señas Vivas".encode("utf-8")
    assert recibido["body"] == "Acabo de activar mi gesto 🚀".encode("utf-8")
