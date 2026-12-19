# Persona 3 · Backend Gestos · spec playground-acciones · tarea 1.6
"""Fixtures del playground: todo lo externo se reemplaza por dobles deterministas.

La fixture autouse `entorno_aislado` del conftest raíz ya aporta un DATA_DIR temporal, así que
`obtener_almacen` (sin override) abre un `playground.db` propio de cada prueba.
"""
from __future__ import annotations

import hashlib
import random
from collections.abc import AsyncIterator, Callable, Iterator
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from backend.core.errors import registrar_manejadores
from backend.core.schemas import Secuencia
from backend.playground import dependencias as dep
from backend.playground.dependencias import FuncionEmbed, Reloj, Resolvedor, Tiempos
from backend.playground.vectores import RepositorioEnMemoria

VERSION_PRUEBA = "prueba-v1"
USUARIO_PRUEBA = "ana"
IP_PUBLICA = "93.184.216.34"
DIMENSION = 128


@pytest.fixture
def embed_falso() -> FuncionEmbed:
    """128 floats deterministas (según el contenido de la secuencia) con norma 1."""

    def embed(secuencia: Secuencia) -> list[float]:
        semilla = hashlib.sha256(secuencia.model_dump_json().encode()).digest()
        azar = random.Random(semilla)
        valores = [azar.uniform(-1.0, 1.0) for _ in range(DIMENSION)]
        norma = sum(v * v for v in valores) ** 0.5
        return [v / norma for v in valores]

    return embed


@pytest.fixture
def repositorio() -> RepositorioEnMemoria:
    return RepositorioEnMemoria()


class TransporteHttp:
    """MockTransport que registra las peticiones; `manejador` se puede cambiar en cada prueba."""

    def __init__(self) -> None:
        self.peticiones: list[httpx.Request] = []
        self.manejador: Callable[[httpx.Request], httpx.Response] = lambda _: httpx.Response(200)
        self.transporte = httpx.MockTransport(self._atender)

    def _atender(self, peticion: httpx.Request) -> httpx.Response:
        self.peticiones.append(peticion)
        return self.manejador(peticion)


@pytest.fixture
def transporte_http() -> TransporteHttp:
    return TransporteHttp()


@pytest.fixture
def reloj() -> Reloj:
    """Reloj UTC que avanza 1 segundo por llamada."""
    actual = datetime(2025, 1, 1, tzinfo=UTC)

    def ahora() -> datetime:
        nonlocal actual
        actual += timedelta(seconds=1)
        return actual

    return ahora


@pytest.fixture
def tiempos_cortos() -> Tiempos:
    return Tiempos(webhook_s=0.05, pipeline_s=0.1)


class ResolvedorFalso:
    """host -> IPs; los hosts sin entrada resuelven a una IP pública."""

    def __init__(self) -> None:
        self.tabla: dict[str, list[str]] = {}

    async def __call__(self, host: str) -> list[str]:
        return self.tabla.get(host, [IP_PUBLICA])


@pytest.fixture
def resolvedor() -> ResolvedorFalso:
    return ResolvedorFalso()


def _crear_app() -> FastAPI:
    """App mínima. Incluye el router del playground solo cuando ya existe (tarea 7.1)."""
    app = FastAPI()
    registrar_manejadores(app)
    from backend.playground import router as modulo

    router = getattr(modulo, "router", None)
    if isinstance(router, APIRouter):
        app.include_router(router)
    return app


@pytest.fixture
def cliente_playground(
    embed_falso: FuncionEmbed,
    repositorio: RepositorioEnMemoria,
    transporte_http: TransporteHttp,
    reloj: Reloj,
    tiempos_cortos: Tiempos,
    resolvedor: ResolvedorFalso,
) -> Iterator[TestClient]:
    app = _crear_app()

    async def cliente_http() -> AsyncIterator[httpx.AsyncClient]:
        async with httpx.AsyncClient(transport=transporte_http.transporte, follow_redirects=False) as c:
            yield c

    def como_resolvedor() -> Resolvedor:
        return resolvedor

    app.dependency_overrides.update(
        {
            dep.obtener_embed: lambda: embed_falso,
            dep.obtener_version: lambda: VERSION_PRUEBA,
            dep.obtener_vectores: lambda: repositorio,
            dep.obtener_cliente_http: cliente_http,
            dep.obtener_resolvedor: como_resolvedor,
            dep.obtener_reloj: lambda: reloj,
            dep.obtener_tiempos: lambda: tiempos_cortos,
        }
    )
    with TestClient(app, headers={"X-Usuario-Id": USUARIO_PRUEBA}) as c:
        yield c
