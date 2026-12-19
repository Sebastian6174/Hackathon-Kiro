# Persona 3 · Backend Gestos · spec playground-acciones · tarea 1.4
"""Pruebas de las dependencias inyectables del playground."""
from __future__ import annotations

import asyncio
import sqlite3
from datetime import UTC

import httpx
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from backend.core.config import obtener_config
from backend.core.errors import registrar_manejadores
from backend.playground import dependencias as dep


@pytest.fixture
def app_minima() -> TestClient:
    app = FastAPI()
    registrar_manejadores(app)

    @app.get("/quien")
    def quien(usuario: str = Depends(dep.obtener_usuario_id)) -> dict[str, str]:
        return {"usuario": usuario}

    return TestClient(app)


def test_falta_encabezado_da_400(app_minima: TestClient) -> None:
    r = app_minima.get("/quien")
    assert r.status_code == 400
    assert r.json()["codigo"] == "usuario_requerido"


def test_encabezado_vacio_da_400(app_minima: TestClient) -> None:
    r = app_minima.get("/quien", headers={"X-Usuario-Id": "   "})
    assert r.status_code == 400
    assert r.json()["codigo"] == "usuario_requerido"


def test_encabezado_valido(app_minima: TestClient) -> None:
    assert app_minima.get("/quien", headers={"X-Usuario-Id": "ana"}).json() == {"usuario": "ana"}


def test_almacen_usa_data_dir_y_cierra() -> None:
    gen = dep.obtener_almacen()
    almacen = next(gen)
    assert (obtener_config().data_dir / "playground.db").exists()
    assert almacen.listar_gestos("u") == []
    gen.close()
    with pytest.raises(sqlite3.ProgrammingError):
        almacen.listar_gestos("u")


def test_tiempos_por_defecto() -> None:
    t = dep.obtener_tiempos()
    assert (t.webhook_s, t.pipeline_s) == (5.0, 10.0)


def test_reloj_devuelve_utc() -> None:
    assert dep.obtener_reloj()().tzinfo == UTC


def test_embed_y_version_vienen_del_codificador() -> None:
    from backend.lsc import encoder

    assert dep.obtener_embed() is encoder.embed
    assert dep.obtener_version() == encoder.version_codificador()


def test_cliente_http_no_sigue_redirecciones() -> None:
    async def usar() -> bool:
        gen = dep.obtener_cliente_http()
        cliente = await gen.__anext__()
        try:
            assert isinstance(cliente, httpx.AsyncClient)
            return cliente.follow_redirects
        finally:
            await gen.aclose()

    assert asyncio.run(usar()) is False


def test_resolvedor_localhost() -> None:
    ips = asyncio.run(dep.obtener_resolvedor()("localhost"))
    assert ips and all(ip in ("127.0.0.1", "::1") for ip in ips)
