# Persona 3 · Backend Gestos · spec playground-acciones · tarea 7.1
"""Prueba de humo de los 6 endpoints del playground con TestClient y dependency_overrides.

La batería completa de la tabla de errores es la tarea 7.2.
"""
from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from .conftest import TransporteHttp


def _secuencia(t_ms: int) -> dict[str, Any]:
    return {"cuadros": [{"t_ms": t_ms, "pose": None, "mano_izquierda": None, "mano_derecha": None}]}


def _gesto_nuevo(nombre: str) -> dict[str, Any]:
    return {"nombre": nombre, "grabaciones": [_secuencia(i) for i in range(5)]}


def test_camino_feliz_recorre_los_6_endpoints(
    cliente_playground: TestClient, transporte_http: TransporteHttp
) -> None:
    c = cliente_playground

    # POST /gestos
    r = c.post("/gestos", json=_gesto_nuevo("Saludo"))
    assert r.status_code == 201, r.text
    gesto = r.json()
    assert gesto["nombre"] == "Saludo" and gesto["accion"] is None

    # GET /gestos
    r = c.get("/gestos")
    assert r.status_code == 200
    assert [g["id"] for g in r.json()] == [gesto["id"]]

    # POST /gestos/reconocer sin acción: coincidencia con accion null explícito
    r = c.post("/gestos/reconocer", json=_secuencia(0))
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["estado"] == "coincidencia"
    assert cuerpo["gesto"]["id"] == gesto["id"]
    assert "accion" in cuerpo and cuerpo["accion"] is None

    # PUT /gestos/{id}/accion
    accion = {"tipo": "texto", "texto": "Hola, soy sorda", "modo": "pantalla_grande"}
    r = c.put(f"/gestos/{gesto['id']}/accion", json=accion)
    assert r.status_code == 200, r.text
    guardada = r.json()["accion"]
    assert guardada["accion"] == accion and guardada["confirmada"] is False

    # POST /gestos/reconocer ahora trae la acción y no ejecuta nada
    r = c.post("/gestos/reconocer", json=_secuencia(0))
    assert r.json()["accion"]["id"] == guardada["id"]
    assert c.get("/acciones/historial").json() == []

    # POST /acciones/{id}/ejecutar sin cuerpo (texto no pide confirmación)
    r = c.post(f"/acciones/{guardada['id']}/ejecutar")
    assert r.status_code == 200, r.text
    ejecucion = r.json()
    assert ejecucion["estado"] == "ejecutada"
    assert ejecucion["resultado"] == {**accion}
    assert transporte_http.peticiones == []

    # GET /acciones/historial
    r = c.get("/acciones/historial", params={"limite": 10})
    assert r.status_code == 200
    registros = r.json()
    assert len(registros) == 1
    assert registros[0]["id"] == ejecucion["historial_id"]
    assert registros[0]["gesto_nombre"] == "Saludo" and registros[0]["estado"] == "ejecutada"


def test_reconocer_sin_coincidencia_no_trae_gesto_ni_accion(
    cliente_playground: TestClient,
) -> None:
    r = cliente_playground.post("/gestos/reconocer", json=_secuencia(0))
    assert r.status_code == 200
    assert r.json() == {"estado": "sin_coincidencia", "umbral": pytest.approx(0.85)}


@pytest.mark.parametrize(
    ("metodo", "ruta", "cuerpo"),
    [
        ("POST", "/gestos", _gesto_nuevo("Saludo")),
        ("GET", "/gestos", None),
        ("POST", "/gestos/reconocer", _secuencia(0)),
        ("PUT", "/gestos/3f6c1a52-8a1e-4a4b-9a57-1b2c3d4e5f60/accion",
         {"tipo": "texto", "texto": "Hola", "modo": "voz"}),
        ("POST", "/acciones/3f6c1a52-8a1e-4a4b-9a57-1b2c3d4e5f60/ejecutar", None),
        ("GET", "/acciones/historial", None),
    ],
)
def test_sin_usuario_responde_400(
    cliente_playground: TestClient, metodo: str, ruta: str, cuerpo: dict[str, Any] | None
) -> None:
    r = cliente_playground.request(metodo, ruta, json=cuerpo, headers={"X-Usuario-Id": ""})
    assert r.status_code == 400
    assert r.json()["codigo"] == "usuario_requerido"
